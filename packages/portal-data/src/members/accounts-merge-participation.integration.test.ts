// @vitest-environment node

/**
 * playa-0i3qp.11.106, against an isolated local Postgres. A participation signature's signer is pinned
 * to the participation's member by a foreign key, so neither may move to another profile. Merging
 * camp profiles transfers only the subject columns in its TRANSFERABLE set; `document_signatures.user_id`
 * and `event_participations.profile_id` are not in it, so a duplicate holding a participation
 * signature is refused before anything is rewritten, rather than splitting the signature from its
 * participation.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { mergeCampProfiles } from "./accounts-merge";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_QUERY_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_QUERY_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;
const sql = () => {
  if (!client) throw new Error("integration database unavailable");
  return client;
};

const YEAR = 2052;
const ids = {
  org: randomUUID(),
  admin: randomUUID(),
  primary: randomUUID(),
  duplicate: randomUUID(),
  event: randomUUID(),
  participation: randomUUID(),
  waiver: randomUUID(),
};

describe.skipIf(!client)("accounts merge keeps a participation signature with its member (playa-0i3qp.11.106)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Merge participation', ${`merge-participation-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, 'admin', 'active'),
        (${ids.primary}, ${ids.org}, ${ids.primary.slice(0, 12)}, 'member', 'active'),
        (${ids.duplicate}, ${ids.org}, ${ids.duplicate.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, published_at)
        VALUES (${ids.event}, ${ids.org}, ${`e-${ids.event}`}, 'Burn', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC', now())`;
      await tx`INSERT INTO public.event_participations (id, org_id, event_id, profile_id, status)
        VALUES (${ids.participation}, ${ids.org}, ${ids.event}, ${ids.duplicate}, 'confirmed')`;
      await tx`INSERT INTO public.documents
        (id, org_id, name, document_type, year, is_active, published_at, requires_esignature)
        VALUES (${ids.waiver}, ${ids.org}, 'Shared waiver', 'waiver', ${YEAR}, true, now(), true)`;
      await tx`INSERT INTO public.document_signatures (org_id, document_id, participation_id, signer_name)
        VALUES (${ids.org}, ${ids.waiver}, ${ids.participation}, 'Duplicate')`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.account_merge_logs WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.document_signatures WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.documents WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("refuses the merge and leaves the duplicate, its participation and its signature in place", async () => {
    await expect(mergeCampProfiles(ids.org, ids.admin, ids.primary, ids.duplicate)).rejects.toThrow(
      /Resolve the duplicate's (document_signatures|event_participations) records before merging/,
    );
    const [row] = await sql()<{ profile_id: string; user_id: string; event_id: string }[]>`
      SELECT p.profile_id, s.user_id, s.event_id
      FROM public.document_signatures s
      JOIN public.event_participations p ON p.id = s.participation_id
      WHERE s.org_id = ${ids.org} AND s.document_id = ${ids.waiver}`;
    expect(row).toEqual({ profile_id: ids.duplicate, user_id: ids.duplicate, event_id: ids.event });
    const [duplicate] = await sql()<{ n: number }[]>`
      SELECT count(*)::int AS n FROM public.profiles WHERE id = ${ids.duplicate}`;
    expect(duplicate?.n).toBe(1);
  });
});
