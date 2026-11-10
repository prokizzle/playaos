// @vitest-environment node

/**
 * playa-0i3qp.11.2.47: on an archived event a dues update that bills (a new amount, or the status
 * back to `pending`) is refused (ADR-132), while reconciliation (marking a record succeeded or
 * failed, or relabelling its method) stays writable; a dues edit never marks a record refunded
 * (playa-0i3qp.11.2.53). The event is reached through the
 * record's collection or through its `dues_payments` lines, and is checked FOR SHARE inside the
 * writer's transaction, so an update that starts while an archive is in flight waits for it.
 */

import { dbAdmin } from "@playa-os/db/client";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { updateDuesRecord } from "./admin";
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

const YEAR = 2039;
const ids = {
  org: randomUUID(),
  member: randomUUID(),
  event: randomUUID(),
  archivedEvent: randomUUID(),
  eventCollection: randomUUID(),
  archivedCollection: randomUUID(),
  /** A record on the archived event's collection. */
  archivedPayment: randomUUID(),
  /** A record with no collection whose only dues line sits on the archived event. */
  linePayment: randomUUID(),
  /** A record on the published event's collection. */
  publishedPayment: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function payment(id: string) {
  const [row] = await sql()<{ amount: string; payment_status: string | null; payment_method: string | null }[]>`
    SELECT amount::text AS amount, payment_status, payment_method FROM public.payments WHERE id = ${id}`;
  return row;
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

describe.skipIf(!client)("updateDuesRecord on an archived event (playa-0i3qp.11.2.47)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Dues update archived', ${`dues-update-archived-${ids.org}`})`;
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
        (${ids.archivedCollection}, ${ids.org}, ${ids.archivedEvent}, NULL, 'Old burn dues', 'active')`;
    });
  });

  beforeEach(async () => {
    await sql().begin(async (tx) => {
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.events SET status = 'published' WHERE id = ${ids.event}`;
      await tx`INSERT INTO public.payments (id, org_id, user_id, amount, payment_status, payment_method, dues_collection_id) VALUES
        (${ids.archivedPayment}, ${ids.org}, ${ids.member}, 100, 'failed', 'cash', ${ids.archivedCollection}),
        (${ids.linePayment}, ${ids.org}, ${ids.member}, 100, 'pending', 'card', NULL),
        (${ids.publishedPayment}, ${ids.org}, ${ids.member}, 100, 'pending', 'cash', ${ids.eventCollection})`;
      await tx`INSERT INTO public.dues_payments (org_id, payment_id, user_id, event_id, description, price, total) VALUES
        (${ids.org}, ${ids.linePayment}, ${ids.member}, ${ids.archivedEvent}, 'Old burn dues', 100, 100)`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.dues_collections WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it.each([
    ["a new amount through the collection", () => ids.archivedPayment, { amount: 150 }],
    ["a status back to pending through the collection", () => ids.archivedPayment, { paymentStatus: "pending" }],
    ["a new amount through a dues line", () => ids.linePayment, { amount: 150 }],
  ])("refuses %s and leaves the record unchanged", async (_label, id, input) => {
    const before = await payment(id());

    await expect(updateDuesRecord(dbAdmin, ids.org, id(), input)).rejects.toMatchObject({
      code: "EVENT_READ_ONLY",
      extra: { eventId: ids.archivedEvent },
    });
    expect(await payment(id())).toEqual(before);
  });

  it("records reconciliation on an archived event", async () => {
    await updateDuesRecord(dbAdmin, ids.org, ids.linePayment, { paymentStatus: "succeeded", paymentMethod: "venmo" });

    expect(await payment(ids.linePayment)).toMatchObject({ payment_status: "succeeded", payment_method: "venmo" });
  });

  it("passes a billing field sent with its current value on an archived event", async () => {
    await updateDuesRecord(dbAdmin, ids.org, ids.archivedPayment, { amount: 100, paymentMethod: "check" });

    expect(await payment(ids.archivedPayment)).toMatchObject({ amount: "100.00", payment_method: "check" });
  });

  it("still edits the amount on a published event", async () => {
    await updateDuesRecord(dbAdmin, ids.org, ids.publishedPayment, { amount: 150 });

    expect((await payment(ids.publishedPayment))?.amount).toBe("150.00");
  });

  it("waits for an archive in flight, then refuses a new amount", async () => {
    // Arrange: the holder archives the event and keeps its row lock until COMMIT.
    const holder = await sql().reserve();
    try {
      await holder`BEGIN`;
      const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await holder`UPDATE public.events SET status = 'archived' WHERE id = ${ids.event}`;

      // Act: the update queues on the event's FOR SHARE behind the archive.
      const update = updateDuesRecord(dbAdmin, ids.org, ids.publishedPayment, { amount: 150 });
      update.catch(() => undefined);
      await waitForBlockedBy(pid);
      await holder`COMMIT`;

      // Assert: the update reads the committed archive. A check before the lock would have written.
      await expect(update).rejects.toMatchObject({ code: "EVENT_READ_ONLY", extra: { eventId: ids.event } });
      expect((await payment(ids.publishedPayment))?.amount).toBe("100.00");
    } finally {
      await holder`ROLLBACK`.catch(() => undefined);
      holder.release();
    }
  });
});
