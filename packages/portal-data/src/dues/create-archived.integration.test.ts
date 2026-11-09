// @vitest-environment node

/**
 * playa-0i3qp.11.2.46: a manual dues record is a new charge, not reconciliation (ADR-132), so
 * `createDuesRecord` refuses a collection of an archived event. The check runs under the event's
 * FOR SHARE lock inside the writer's transaction, so a create that starts while an archive is in
 * flight waits for it, is refused, and leaves no payments row. Annual collections and records with
 * no collection stay writable.
 */

import { dbAdmin } from "@playa-os/db/client";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createDuesRecord } from "./admin";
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
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 3, prepare: false }) : null;

const YEAR = 2038;
const ids = {
  org: randomUUID(),
  member: randomUUID(),
  event: randomUUID(),
  archivedEvent: randomUUID(),
  eventCollection: randomUUID(),
  archivedCollection: randomUUID(),
  annualCollection: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function paymentCount(collectionId: string | null) {
  const [row] = await sql()<{ count: number }[]>`
    SELECT count(*)::int AS count FROM public.payments
    WHERE org_id = ${ids.org} AND user_id = ${ids.member}
      AND dues_collection_id IS NOT DISTINCT FROM ${collectionId}`;
  return row?.count ?? 0;
}

/** Resolve once another backend is blocked by `blockerPid`; fail well inside the 5 s test timeout. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 2_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) >= 1) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("No backend blocked on the holder");
}

describe.skipIf(!client)("createDuesRecord on an archived event (playa-0i3qp.11.2.46)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Dues create archived', ${`dues-create-archived-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC', now()),
        (${ids.archivedEvent}, ${ids.org}, ${`old-${ids.archivedEvent}`}, 'Old burn', 'archived',
          ${`${YEAR - 1}-08-25`}, ${`${YEAR - 1}-09-01`}, 'UTC', now())`;
      await tx`INSERT INTO public.dues_collections (id, org_id, event_id, camp_year, title, status) VALUES
        (${ids.eventCollection}, ${ids.org}, ${ids.event}, NULL, 'Burn dues', 'active'),
        (${ids.archivedCollection}, ${ids.org}, ${ids.archivedEvent}, NULL, 'Old burn dues', 'active'),
        (${ids.annualCollection}, ${ids.org}, NULL, ${YEAR}, 'Annual dues', 'active')`;
    });
  });

  beforeEach(async () => {
    await sql()`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
    await sql()`UPDATE public.events SET status = 'published' WHERE id = ${ids.event}`;
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.dues_collections WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("refuses a collection of an archived event and writes no payment", async () => {
    await expect(
      createDuesRecord(dbAdmin, ids.org, { userId: ids.member, amount: 100, duesCollectionId: ids.archivedCollection }),
    ).rejects.toMatchObject({ code: "EVENT_READ_ONLY", extra: { eventId: ids.archivedEvent } });
    expect(await paymentCount(ids.archivedCollection)).toBe(0);
  });

  it("waits for an archive in flight, then refuses, leaving no payment", async () => {
    // Arrange: the holder archives the event and keeps its row lock until COMMIT.
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`UPDATE public.events SET status = 'archived' WHERE id = ${ids.event}`;

      // Act: the create queues on the event's FOR SHARE behind the archive.
      const create = createDuesRecord(dbAdmin, ids.org, {
        userId: ids.member,
        amount: 100,
        duesCollectionId: ids.eventCollection,
      });
      create.catch(() => undefined);
      await waitForBlockedBy(pid);
      await holder`COMMIT`;

      // Assert: the create reads the committed archive. A check before the lock would have inserted.
      await expect(create).rejects.toMatchObject({ code: "EVENT_READ_ONLY", extra: { eventId: ids.event } });
      expect(await paymentCount(ids.eventCollection)).toBe(0);
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });

  it.each([
    ["a published event's collection", () => ids.eventCollection],
    ["an annual collection", () => ids.annualCollection],
    ["no collection", () => null],
  ])("still creates a pending record for %s", async (_label, collection) => {
    const collectionId = collection();
    const result = await createDuesRecord(dbAdmin, ids.org, {
      userId: ids.member,
      amount: 100,
      ...(collectionId ? { duesCollectionId: collectionId } : {}),
    });

    expect(result).toMatchObject({ ok: true });
    expect(await paymentCount(collectionId)).toBe(1);
  });
});
