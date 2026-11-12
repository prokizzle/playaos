// @vitest-environment node

/**
 * playa-0i3qp.11.128: the admin refund of a Givebutter payment reopens its reserved rentals to
 * `pending_payment`, against an isolated local Postgres. The payment covers two rentals in two events,
 * each with a bike, so the bike window trigger fires on both rows.
 *
 *   - both rentals reopen, with the deposit unpaid;
 *   - the refund takes the rentals, then the events in id order, then the bikes in id order
 *     (context/knowledge/patterns/event-row-lock-order.md). A second connection holds one step's rows,
 *     and the probe checks what the refund already holds while it waits there. Left to the trigger,
 *     the update took each row's event and bike in scan order, so the probes would see an event or a
 *     bike taken out of that order.
 */

import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

// Givebutter's API is the only boundary mocked: it reports the transaction refunded.
vi.mock("../givebutter/credentials", () => ({ getGivebutterSecrets: async () => ({ apiKey: "test-key" }) }));
vi.mock("../givebutter/client", () => ({
  GivebutterClient: class {
    async getTransaction() {
      return { transactions: [{ refunded: true, refunded_at: "2041-03-02T00:00:00Z" }] };
    }
  },
}));

const { applyAdminPaymentOperation } = await import("./admin");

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
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 4, prepare: false }) : null;

const YEAR = 2041;
const LOCK_NOT_AVAILABLE = "55P03";
const ids = {
  org: randomUUID(),
  admin: randomUUID(),
  member: randomUUID(),
  type: randomUUID(),
  events: [randomUUID(), randomUUID()].sort(),
  bikes: [randomUUID(), randomUUID()].sort(),
};
// Rental 0 rides the higher bike in the lower event, so neither id order matches the other.
const RENTALS = [
  { id: randomUUID(), event: ids.events[0], bike: ids.bikes[1] },
  { id: randomUUID(), event: ids.events[1], bike: ids.bikes[0] },
];
let paymentId = "";

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** A succeeded Givebutter payment by the member, with a dues line and the two reserved rentals. */
async function seedPayment() {
  const transactionId = `gb-${randomUUID()}`;
  paymentId = randomUUID();
  await sql().begin(async (tx) => {
    await tx`INSERT INTO public.payments
      (id, org_id, user_id, amount, payment_method, payment_status, payment_date, givebutter_transaction_id)
      VALUES (${paymentId}, ${ids.org}, ${ids.member}, 300, 'givebutter', 'succeeded', ${`${YEAR}-03-01`}, ${transactionId})`;
    await tx`INSERT INTO public.dues_payments
      (org_id, payment_id, user_id, paid_by_user_id, description, price, total, category, dues_type, event_id, year)
      VALUES (${ids.org}, ${paymentId}, ${ids.member}, ${ids.member}, 'Dues', 300, 300, 'base_dues', 'base_dues',
        ${ids.events[0] ?? null}, NULL)`;
    for (const rental of RENTALS) {
      await tx`INSERT INTO public.bike_rentals
        (id, org_id, event_id, year, member_id, type_id, bike_id, status, waiver_signed_at, deposit_paid, payment_transaction_id)
        VALUES (${rental.id}, ${ids.org}, ${rental.event ?? null}, ${YEAR}, ${ids.member}, ${ids.type},
          ${rental.bike ?? null}, 'reserved', now(), true, ${transactionId})`;
    }
  });
}

async function rentals() {
  return sql()<{ id: string; status: string; deposit_paid: boolean }[]>`
    SELECT id, status::text, deposit_paid FROM public.bike_rentals WHERE org_id = ${ids.org} ORDER BY id`;
}

/** Whether another transaction holds the row: a NOWAIT lock on it fails with lock_not_available. */
async function isLocked(table: "bike_rentals" | "events" | "bike_inventory", id: string): Promise<boolean> {
  try {
    await sql().begin(async (tx) => {
      if (table === "events") await tx`SELECT id FROM public.events WHERE id = ${id} FOR UPDATE NOWAIT`;
      else await tx`SELECT id FROM ${tx(table)} WHERE id = ${id} FOR NO KEY UPDATE NOWAIT`;
    });
    return false;
  } catch (error) {
    if ((error as { code?: string }).code === LOCK_NOT_AVAILABLE) return true;
    throw error;
  }
}

/** Wait until a backend is blocked on a row lock while running a query against `table`. */
async function waitForWaiter(table: string): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE ${`%from "${table}"%`}`;
    if ((row?.waiting ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`no refund blocked on ${table}`);
}

/** Hold `rows` FOR UPDATE in a second connection while `probe` runs against a refund waiting on them. */
async function refundBlockedOn(
  table: "events" | "bike_inventory",
  rows: readonly string[],
  probe: () => Promise<void>,
): Promise<void> {
  const holder = await sql().reserve();
  try {
    await holder`BEGIN`;
    await holder`SELECT id FROM ${holder(table)} WHERE id IN ${holder(rows)} ORDER BY id FOR UPDATE`;
    const refund = applyAdminPaymentOperation(ids.org, ids.admin, { action: "refund", paymentId });
    try {
      await waitForWaiter(table);
      await probe();
    } finally {
      await holder`ROLLBACK`;
      await refund;
    }
  } finally {
    holder.release();
  }
}

describe.skipIf(!client)("admin refund reopens rentals in the global lock order (playa-0i3qp.11.128)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Refund rentals', ${`refund-rentals-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, admin_roles) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, 'admin', 'active', ARRAY['finance']),
        (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active', ARRAY[]::text[])`;
      await tx`INSERT INTO public.events
        (id, org_id, slug, name, status, start_date, end_date, timezone, published_at) VALUES
        (${ids.events[0] ?? null}, ${ids.org}, ${`spring-${ids.events[0]}`}, 'Spring burn', 'published',
          ${`${YEAR}-05-01`}, ${`${YEAR}-05-05`}, 'UTC', now()),
        (${ids.events[1] ?? null}, ${ids.org}, ${`main-${ids.events[1]}`}, 'Main burn', 'published',
          ${`${YEAR}-08-25`}, ${`${YEAR}-09-01`}, 'UTC', now())`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response) VALUES
        (${ids.org}, ${ids.events[0] ?? null}, ${ids.member}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.events[1] ?? null}, ${ids.member}, 'confirmed', 'attending')`;
      await tx`INSERT INTO public.bike_types (id, org_id, name, deposit_amount)
        VALUES (${ids.type}, ${ids.org}, ${`Cruiser ${ids.type}`}, 50)`;
      await tx`INSERT INTO public.bike_inventory (id, org_id, bike_id, type_id, status) VALUES
        (${ids.bikes[0] ?? null}, ${ids.org}, ${`B-${ids.bikes[0]}`}, ${ids.type}, 'available'),
        (${ids.bikes[1] ?? null}, ${ids.org}, ${`B-${ids.bikes[1]}`}, ${ids.type}, 'available')`;
    });
  });

  beforeEach(async () => {
    await sql().begin(async (tx) => {
      await tx`DELETE FROM public.bike_rentals WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
    });
    await seedPayment();
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.bike_rentals WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.bike_inventory WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.bike_types WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("reopens both rentals to pending_payment with the deposit unpaid", async () => {
    await applyAdminPaymentOperation(ids.org, ids.admin, { action: "refund", paymentId });

    const expected = RENTALS.map((rental) => ({ id: rental.id, status: "pending_payment", deposit_paid: false }));
    expect(await rentals()).toEqual(expected.sort((a, b) => a.id.localeCompare(b.id)));
  });

  it("holds both rentals and no bike while it waits on the second event", async () => {
    await refundBlockedOn("events", [ids.events[1] ?? ""], async () => {
      for (const rental of RENTALS) expect(await isLocked("bike_rentals", rental.id)).toBe(true);
      expect(await isLocked("events", ids.events[0] ?? "")).toBe(true);
      for (const bike of ids.bikes) expect(await isLocked("bike_inventory", bike)).toBe(false);
    });

    expect((await rentals()).map((rental) => rental.status)).toEqual(["pending_payment", "pending_payment"]);
  });

  it("holds both events while it waits on the bikes", async () => {
    await refundBlockedOn("bike_inventory", ids.bikes, async () => {
      for (const event of ids.events) expect(await isLocked("events", event)).toBe(true);
    });

    expect((await rentals()).map((rental) => rental.status)).toEqual(["pending_payment", "pending_payment"]);
  });
});
