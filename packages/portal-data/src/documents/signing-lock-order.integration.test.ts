// @vitest-environment node

import * as relations from "@playa-os/db/relations";
import * as schema from "@playa-os/db/schema";
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("../email/client", () => ({
  sendBulkEmails: vi.fn().mockResolvedValue(undefined),
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
}));
vi.mock("../notifications/push", () => ({
  sendPush: vi.fn().mockResolvedValue(undefined),
  pushNoop: () => undefined,
}));
// The signed PDF is storage work, not the lock order under test.
vi.mock("./signed-pdf", () => ({ buildSignedPdf: vi.fn().mockResolvedValue({ pdfPath: "signed.pdf" }) }));
vi.mock("@playa-os/portal-infra/storage/client", () => ({ getSignedDownloadUrl: vi.fn(), uploadFile: vi.fn() }));

/**
 * A member signature keeps the lattice order against an approval of the same application, on an
 * isolated local Postgres (#2358 review; context/knowledge/patterns/event-row-lock-order.md).
 *
 * A barrier holds the application FOR UPDATE. The approval queues behind it holding the applicant's
 * profile, and then the signature starts. When the signature took the event FOR SHARE first, its
 * insert queued for the application (sync_document_signature_event_id) behind the approval; once
 * the barrier released, the approval waited for the event FOR UPDATE that the signature held, and
 * the signature waited for the application the approval held (40P01). Signing now locks the org
 * and the profile first, so it queues behind the approval holding nothing and both complete.
 * No sleeps: each step waits until the expected backends are blocked.
 */
const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_ARCHIVE_WRITE_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_ARCHIVE_WRITE_TESTS=1 only with an isolated local Supabase database");
}
const enabled = requested && !!databaseUrl && localDatabase;
const client = enabled && databaseUrl ? postgres(databaseUrl, { max: 6, prepare: false }) : null;
const db = client ? drizzle(client, { schema: { ...schema, ...relations } }) : null;

const { transitionApplicationForOrg } = await import("../applications/transition");
const { signMemberDocument } = await import("./member-signing");

const YEAR = 2044;
const ids = {
  org: randomUUID(),
  event: randomUUID(),
  admin: randomUUID(),
  applicant: randomUUID(),
  application: randomUUID(),
  waiver: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** Resolve once `count` other backends are blocked by `blockerPid`. */
async function waitForBlockedBy(blockerPid: number, count = 1, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Fewer than ${count} backend(s) blocked on the holder`);
}

/** Resolve once `count` backends wait on a lock, directly or behind another waiter. */
async function waitForLockWaiters(count: number, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE wait_event_type = 'Lock' AND datname = current_database()`;
    if ((row?.waiting ?? 0) >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Fewer than ${count} backend(s) waiting on a lock`);
}

describe.skipIf(!enabled)("a member signature locks in lattice order (#2358 review)", () => {
  beforeAll(async () => {
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset)
        VALUES (${ids.org}, 'Signing Lock Camp', ${`signing-lock-${ids.org}`}, 'theme_camp')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, first_name, last_name, email) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 8)}, 'admin', 'active', 'Admin', 'User', ${`admin-${ids.org}@example.test`}),
        (${ids.applicant}, ${ids.org}, ${ids.applicant.slice(0, 8)}, 'applicant', 'interviewed', 'Signing', 'Person',
          ${`signing-${ids.org}@example.test`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset, published_at)
        VALUES (${ids.event}, ${ids.org}, 'signing-lock', 'Signing Lock', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-02`}, 'America/Denver', 'theme_camp', now())`;
      await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${ids.org}, ${YEAR}, 'active')`;
      await tx`INSERT INTO public.applications (id, org_id, user_id, year, event_id, status, agrees_to_principles)
        VALUES (${ids.application}, ${ids.org}, ${ids.applicant}, ${YEAR}, ${ids.event}, 'interviewed', true)`;
      // An event-less waiver: signed on the event's page it carries the application, so the insert
      // trigger takes the application FOR SHARE.
      await tx`INSERT INTO public.documents
        (id, org_id, name, document_type, year, is_active, published_at, requires_esignature)
        VALUES (${ids.waiver}, ${ids.org}, 'Camp waiver', 'waiver', ${YEAR}, true, now(), true)`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.document_signatures WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.documents WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.application_audit_logs WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.member_camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.applications WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("an approval and a signature on the same application both complete", async () => {
    if (!db) throw new Error("no database");
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`SELECT id FROM public.applications WHERE id = ${ids.application} FOR UPDATE`;

      // The approval holds the applicant's profile and waits for the application.
      const approval = transitionApplicationForOrg({
        db,
        orgId: ids.org,
        applicationId: ids.application,
        to: "approved",
        actorProfileId: ids.admin,
      });
      approval.catch(() => undefined);
      await waitForBlockedBy(pid);
      // A verified admin skips the participation gate, so the approval's participation write does
      // not decide whether the signature is allowed; only the lock order is under test.
      const signature = signMemberDocument({
        orgId: ids.org,
        profileId: ids.applicant,
        documentId: ids.waiver,
        admin: true,
        renderedEventId: ids.event,
      });
      signature.catch(() => undefined);
      await waitForLockWaiters(2);

      await holder`COMMIT`;
      expect(await approval).toMatchObject({ ok: true, value: { status: "approved" } });
      expect(await signature).toMatchObject({ ok: true });
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }

    const rows = await sql()<{ event_id: string | null; application_id: string | null }[]>`
      SELECT event_id, application_id FROM public.document_signatures
      WHERE org_id = ${ids.org} AND user_id = ${ids.applicant} AND document_id = ${ids.waiver}`;
    expect(rows).toEqual([{ event_id: ids.event, application_id: ids.application }]);
  });
});
