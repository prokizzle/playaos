// @vitest-environment node

/**
 * playa-0i3qp.11.28: profiles.status is org membership, driven by any paid ledger of the active camp
 * year, against an isolated local Postgres. Two same-year events each charge base dues:
 *
 *   - paying one makes the member active;
 *   - refunding one of two paid events keeps them active; refunding the last demotes them;
 *   - two refunds on the two events at once demote exactly once, without a deadlock;
 *   - a payment toward another year's ledger is recorded and promotes no one (not_current_ledger);
 *   - two Givebutter deliveries for one attendee, each holding its ledger lines' KEY SHARE on the
 *     profile when it reaches the gate, promote exactly once without a deadlock;
 *   - a refund racing a Givebutter replay of the payment it refunds (payment row, then the gate's
 *     profile lock) finishes without a deadlock;
 *   - a refund racing a manual payment (profile first, no existing ledger row) finishes without a
 *     deadlock.
 *
 * The refund writer here follows apps/portal recordRefund: `lockMemberRefund` (org, ledger rows,
 * profile), then the refund rows, then the gate, in one transaction.
 */

import { dbAdmin } from "@playa-os/db/client";
import { duesPayments, payments } from "@playa-os/db/schema";
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { activateAttendeeIfDuesCovered } from "../givebutter/processors/ticket-activation";
import { lockPaymentRow } from "../givebutter/processors/transaction-lock";
import { applyAdminPaymentOperation } from "./admin";
import { applyProfileLifecycle } from "./dues-scope";
import { lockMemberRefund } from "./refund-locks";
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

const YEAR = 2039;
const PAST_YEAR = 2038;
const DUES = 300;
const ids = {
  org: randomUUID(),
  admin: randomUUID(),
  member: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
  tierA: randomUUID(),
  tierB: randomUUID(),
  pastTier: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function memberStatus() {
  const [row] = await sql()<{ status: string }[]>`
    SELECT status FROM public.profiles WHERE org_id = ${ids.org} AND id = ${ids.member}`;
  return row?.status;
}

async function setStatus(status: string) {
  await sql()`UPDATE public.profiles SET status = ${status} WHERE org_id = ${ids.org} AND id = ${ids.member}`;
}

function pay(scope: { year: number; eventId?: string }) {
  return applyAdminPaymentOperation(
    ids.org,
    ids.admin,
    { action: "manual_payment", payerId: ids.member, amount: DUES, method: "cash" },
    scope,
  );
}

/** recordRefund's transaction: its lock prelude, then the refund rows, then the gate. */
function refund(eventId: string) {
  return dbAdmin.transaction(async (tx) => {
    await lockMemberRefund(tx, ids.org, ids.member, { year: YEAR, eventId });
    const [payment] = await tx
      .insert(payments)
      .values({
        orgId: ids.org,
        userId: ids.member,
        amount: String(-DUES),
        paymentMethod: "refund",
        paymentStatus: "succeeded",
        paymentDate: new Date().toISOString(),
        rawWebhookData: { manual: true, refund: true },
      })
      .returning({ id: payments.id });
    if (!payment) throw new Error("refund insert returned no row");
    await tx.insert(duesPayments).values({
      orgId: ids.org,
      paymentId: payment.id,
      userId: ids.member,
      description: "Refund",
      itemType: "refund",
      price: String(-DUES),
      discount: "0",
      total: String(-DUES),
      quantity: 1,
      category: "base_dues",
      duesType: "base_dues",
      eventId,
      year: null,
    });
    return applyProfileLifecycle(
      tx,
      ids.org,
      { year: YEAR, eventId },
      {
        action: "recordRefund",
        memberId: ids.member,
        to: "approved",
      },
    );
  });
}

/** A Givebutter delivery's ledger writes: a succeeded payment and its dues line, both for the member. */
async function givebutterLines(tx: Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0], eventId: string) {
  const [payment] = await tx
    .insert(payments)
    .values({
      orgId: ids.org,
      userId: ids.member,
      amount: String(DUES),
      paymentMethod: "givebutter",
      paymentStatus: "succeeded",
      paymentDate: new Date().toISOString(),
      rawWebhookData: { test: "givebutter-race" },
    })
    .returning({ id: payments.id });
  if (!payment) throw new Error("payment insert returned no row");
  await tx.insert(duesPayments).values({
    orgId: ids.org,
    paymentId: payment.id,
    userId: ids.member,
    description: "Ticket",
    itemType: "ticket",
    price: String(DUES),
    discount: "0",
    total: String(DUES),
    quantity: 1,
    category: "base_dues",
    duesType: "base_dues",
    eventId,
    year: null,
  });
  return payment.id;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Drizzle wraps the Postgres error; its SQLSTATE (40P01 on a deadlock) is on `cause`. */
function failureCodes(results: PromiseSettledResult<unknown>[]) {
  const sqlState = (reason: unknown) => (reason as { cause?: { code?: string } }).cause?.code;
  return results
    .filter((r): r is PromiseRejectedResult => r.status === "rejected")
    .map((f) => `${sqlState(f.reason) ?? "no sqlstate"}: ${String(f.reason)}`);
}

function barrier(parties: number) {
  let arrived = 0;
  let release!: () => void;
  const all = new Promise<void>((resolve) => {
    release = resolve;
  });
  return async () => {
    arrived += 1;
    if (arrived === parties) release();
    await all;
  };
}

/** The tier names its own ledger (an event, or the annual year). */
async function assignTier(tierId: string) {
  await applyAdminPaymentOperation(ids.org, ids.admin, {
    action: "assign_fee",
    memberId: ids.member,
    feeTierId: tierId,
    feeType: "base",
  });
}

describe.skipIf(!client)("profile lifecycle follows any paid active-year ledger (playa-0i3qp.11.28)", () => {
  beforeAll(async () => {
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Any ledger', ${`any-ledger-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, 'admin', 'active'),
        (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'approved')`;
      await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES
        (${ids.org}, ${YEAR}, 'active'), (${ids.org}, ${PAST_YEAR}, 'finalized')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, start_date) VALUES
        (${ids.eventA}, ${ids.org}, ${`burn-${ids.eventA}`}, 'Burn', ${`${YEAR}-08-25`}),
        (${ids.eventB}, ${ids.org}, ${`retreat-${ids.eventB}`}, 'Retreat', ${`${YEAR}-04-10`})`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.org}, ${ids.eventA}, ${ids.member}, 'confirmed'),
        (${ids.org}, ${ids.eventB}, ${ids.member}, 'confirmed')`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year) VALUES
        (${ids.tierA}, ${ids.org}, ${ids.eventA}, 'base_dues', 'Burn dues', ${DUES}, ${YEAR}),
        (${ids.tierB}, ${ids.org}, ${ids.eventB}, 'base_dues', 'Retreat dues', ${DUES}, ${YEAR}),
        (${ids.pastTier}, ${ids.org}, NULL, 'base_dues', 'Past dues', ${DUES}, ${PAST_YEAR})`;
    });
    await assignTier(ids.tierA);
    await assignTier(ids.tierB);
    await assignTier(ids.pastTier);
  });

  beforeEach(async () => {
    await sql().begin(async (tx) => {
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.profiles SET status = 'approved' WHERE org_id = ${ids.org} AND id = ${ids.member}`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await withLegacyAnnualSeed(client, async (tx) => {
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.fee_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.fee_tiers WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_years WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("makes the member active once one of two same-year events is paid", async () => {
    await pay({ year: YEAR, eventId: ids.eventA });
    expect(await memberStatus()).toBe("active");
  });

  it("keeps the member active after refunding one of two paid events, and demotes on the last", async () => {
    await pay({ year: YEAR, eventId: ids.eventA });
    await pay({ year: YEAR, eventId: ids.eventB });
    expect(await memberStatus()).toBe("active");

    await expect(refund(ids.eventA)).resolves.toBe(false);
    expect(await memberStatus()).toBe("active");

    await expect(refund(ids.eventB)).resolves.toBe(true);
    expect(await memberStatus()).toBe("approved");
  });

  it("demotes exactly once when both events are refunded at the same time", async () => {
    for (let round = 0; round < 3; round++) {
      await sql()`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await sql()`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await setStatus("approved");
      await pay({ year: YEAR, eventId: ids.eventA });
      await pay({ year: YEAR, eventId: ids.eventB });
      expect(await memberStatus()).toBe("active");

      const results = await Promise.allSettled([refund(ids.eventA), refund(ids.eventB)]);

      const failures = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(failures.map((f) => String(f.reason))).toEqual([]);
      const demotions = results.filter((r) => r.status === "fulfilled" && r.value === true);
      expect(demotions).toHaveLength(1);
      expect(await memberStatus()).toBe("approved");
    }
  });

  it("records a payment toward another year without promoting the member", async () => {
    await expect(pay({ year: PAST_YEAR })).resolves.toMatchObject({ success: true });
    expect(await memberStatus()).toBe("approved");
    const [line] = await sql()<{ year: number | null }[]>`
      SELECT year FROM public.dues_payments WHERE org_id = ${ids.org} AND user_id = ${ids.member}`;
    expect(line?.year).toBe(PAST_YEAR);
  });

  it("promotes once when two Givebutter deliveries for one attendee reach the gate together", async () => {
    for (let round = 0; round < 3; round++) {
      await sql()`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await sql()`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await setStatus("approved");

      // Both deliveries hold their lines' KEY SHARE on the profile before either asks the gate for
      // its profile lock, the interleaving that deadlocks a FOR UPDATE gate.
      const bothWritten = barrier(2);
      const deliver = (eventId: string) =>
        dbAdmin.transaction(async (tx) => {
          const paymentId = await givebutterLines(tx, eventId);
          await bothWritten();
          return activateAttendeeIfDuesCovered(
            tx,
            { orgId: ids.org, eventId, year: YEAR },
            { id: ids.member, status: "approved" },
            paymentId,
          );
        });

      const results = await Promise.allSettled([deliver(ids.eventA), deliver(ids.eventB)]);

      expect(failureCodes(results)).toEqual([]);
      const promotions = results.filter((r) => r.status === "fulfilled" && r.value === true);
      expect(promotions).toHaveLength(1);
      expect(await memberStatus()).toBe("active");
    }
  });

  it("refunds without a deadlock while a Givebutter replay of the refunded payment reaches the gate", async () => {
    for (let round = 0; round < 3; round++) {
      await sql()`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await sql()`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await setStatus("approved");
      const paymentId = await dbAdmin.transaction((tx) => givebutterLines(tx, ids.eventA));

      // The replay holds the payment row, as processTicket does, and asks the gate for the profile
      // only after the refund has started. A refund that held the profile while it waited for that
      // payment row deadlocked here.
      const paymentLocked = deferred();
      const replay = dbAdmin.transaction(async (tx) => {
        await lockPaymentRow(tx, paymentId);
        paymentLocked.resolve();
        await new Promise((resolve) => setTimeout(resolve, 300));
        return activateAttendeeIfDuesCovered(
          tx,
          { orgId: ids.org, eventId: ids.eventA, year: YEAR },
          { id: ids.member, status: "approved" },
          paymentId,
        );
      });
      await paymentLocked.promise;
      const results = await Promise.allSettled([replay, refund(ids.eventA)]);

      expect(failureCodes(results)).toEqual([]);
      // The replay promotes first; the refund, waiting on its payment row, then demotes.
      expect(results.map((r) => (r.status === "fulfilled" ? r.value : r.reason))).toEqual([true, true]);
      expect(await memberStatus()).toBe("approved");
    }
  });

  it("refunds one event while a manual payment for another runs, without a deadlock", async () => {
    // A manual payment locks the profile before it inserts its lines but locks no existing ledger
    // row, so a refund holding its ledger rows and waiting for the profile forms no cycle with it.
    for (let round = 0; round < 3; round++) {
      await sql()`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await sql()`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await setStatus("approved");
      await pay({ year: YEAR, eventId: ids.eventA });
      expect(await memberStatus()).toBe("active");

      const results = await Promise.allSettled([refund(ids.eventA), pay({ year: YEAR, eventId: ids.eventB })]);

      expect(failureCodes(results)).toEqual([]);
      // Either order ends with event B paid, so the member stays or becomes active again.
      expect(await memberStatus()).toBe("active");
    }
  });
});
