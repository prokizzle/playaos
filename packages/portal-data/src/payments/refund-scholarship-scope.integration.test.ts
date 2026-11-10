// @vitest-environment node

/**
 * playa-0i3qp.11.4.6: a refund resets the scholarship of the ledger the payment paid, against an
 * isolated local Postgres. The member holds a used scholarship for each of two same-year events and
 * an annual one; the payer, who paid on the member's behalf, holds an annual one of the same year.
 *
 *   - the apply_givebutter_refund RPC resets only the paid event's scholarship, never the sibling
 *     event's, the annual one, or the payer's, even though all share the year;
 *   - an annual line resets only the member's annual scholarship;
 *   - the RPC replayed twice, in sequence or at once, reverses once;
 *   - the TS applyRefund and the admin refund apply the same rule as the RPC.
 */

import { dbAdmin } from "@playa-os/db/client";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { applyRefund } from "../givebutter/processors/apply-refund";
import { applyAdminPaymentOperation } from "./admin";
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

const YEAR = 2041;
const ids = {
  org: randomUUID(),
  admin: randomUUID(),
  member: randomUUID(),
  payer: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
};
const SCHOLARSHIPS = {
  eventA: randomUUID(),
  eventB: randomUUID(),
  annual: randomUUID(),
  payerAnnual: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

/** A succeeded Givebutter payment by the payer, with one dues line covering the member. */
async function seedPayment(line: { eventId: string | null; year: number | null }) {
  const transactionId = `gb-${randomUUID()}`;
  const paymentId = randomUUID();
  await sql().begin(async (tx) => {
    await tx`INSERT INTO public.payments
      (id, org_id, user_id, amount, payment_method, payment_status, payment_date, givebutter_transaction_id)
      VALUES (${paymentId}, ${ids.org}, ${ids.payer}, 300, 'givebutter', 'succeeded', ${`${YEAR}-03-01`}, ${transactionId})`;
    await tx`INSERT INTO public.dues_payments
      (org_id, payment_id, user_id, paid_by_user_id, description, price, total, category, dues_type, event_id, year)
      VALUES (${ids.org}, ${paymentId}, ${ids.member}, ${ids.payer}, 'Dues', 300, 300, 'base_dues', 'base_dues',
        ${line.eventId}, ${line.year})`;
  });
  return { transactionId, paymentId };
}

async function rpc(transactionId: string) {
  const [row] = await sql()<{ result: { success: boolean; payment_id?: string } }[]>`
    SELECT public.apply_givebutter_refund(${transactionId}, ${ids.org}::uuid) AS result`;
  return row?.result;
}

async function statuses() {
  const rows = await sql()<{ id: string; status: string }[]>`
    SELECT id, status::text FROM public.scholarships WHERE org_id = ${ids.org}`;
  const byId = new Map(rows.map((row) => [row.id, row.status]));
  return {
    eventA: byId.get(SCHOLARSHIPS.eventA),
    eventB: byId.get(SCHOLARSHIPS.eventB),
    annual: byId.get(SCHOLARSHIPS.annual),
    payerAnnual: byId.get(SCHOLARSHIPS.payerAnnual),
  };
}

const ALL_USED = { eventA: "used", eventB: "used", annual: "used", payerAnnual: "used" };

describe.skipIf(!client)("refunds reset the paid ledger's scholarship only (playa-0i3qp.11.4.6)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Refund scope', ${`refund-scope-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status, admin_roles) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, 'admin', 'active', ARRAY['finance']),
        (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active', ARRAY[]::text[]),
        (${ids.payer}, ${ids.org}, ${ids.payer.slice(0, 12)}, 'member', 'active', ARRAY[]::text[])`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, start_date) VALUES
        (${ids.eventA}, ${ids.org}, ${`burn-${ids.eventA}`}, 'Burn', ${`${YEAR}-08-25`}),
        (${ids.eventB}, ${ids.org}, ${`retreat-${ids.eventB}`}, 'Retreat', ${`${YEAR}-04-10`})`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.org}, ${ids.eventA}, ${ids.member}, 'confirmed'),
        (${ids.org}, ${ids.eventB}, ${ids.member}, 'confirmed')`;
      // The event scholarships also carry the year, so a year-only reset would reach them.
      await tx`INSERT INTO public.scholarships (id, org_id, user_id, event_id, year, promo_code, discount_amount, status)
        VALUES
        (${SCHOLARSHIPS.eventA}, ${ids.org}, ${ids.member}, ${ids.eventA}, ${YEAR}, 'BURN', 100, 'used'),
        (${SCHOLARSHIPS.eventB}, ${ids.org}, ${ids.member}, ${ids.eventB}, ${YEAR}, 'RETREAT', 100, 'used'),
        (${SCHOLARSHIPS.annual}, ${ids.org}, ${ids.member}, NULL, ${YEAR}, 'ANNUAL', 100, 'used'),
        (${SCHOLARSHIPS.payerAnnual}, ${ids.org}, ${ids.payer}, NULL, ${YEAR}, 'PAYER', 100, 'used')`;
    });
  });

  beforeEach(async () => {
    await sql().begin(async (tx) => {
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`UPDATE public.scholarships SET status = 'used', used_at = now() WHERE org_id = ${ids.org}`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.scholarships WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("the RPC resets the paid event's scholarship, not the same-year sibling, annual or payer one", async () => {
    const { transactionId } = await seedPayment({ eventId: ids.eventA, year: null });

    await expect(rpc(transactionId)).resolves.toMatchObject({ success: true });

    expect(await statuses()).toEqual({ ...ALL_USED, eventA: "assigned" });
  });

  it("the RPC resets only the member's annual scholarship for an annual line", async () => {
    const { transactionId } = await seedPayment({ eventId: null, year: YEAR });

    await expect(rpc(transactionId)).resolves.toMatchObject({ success: true });

    expect(await statuses()).toEqual({ ...ALL_USED, annual: "assigned" });
  });

  it("the RPC replayed after a re-use reverses nothing the second time", async () => {
    const { transactionId, paymentId } = await seedPayment({ eventId: ids.eventA, year: null });
    await expect(rpc(transactionId)).resolves.toEqual({ success: true, payment_id: paymentId });
    // The member uses the scholarship again; a redelivery of the same refund must not free it.
    await sql()`UPDATE public.scholarships SET status = 'used' WHERE id = ${SCHOLARSHIPS.eventA}`;

    await expect(rpc(transactionId)).resolves.toEqual({ success: true, payment_id: paymentId });

    expect(await statuses()).toEqual(ALL_USED);
  });

  it("two concurrent deliveries of one refund both succeed and refund once", async () => {
    const { transactionId, paymentId } = await seedPayment({ eventId: ids.eventA, year: null });

    const results = await Promise.allSettled([rpc(transactionId), rpc(transactionId)]);

    expect(results.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
    const [row] = await sql()<{ payment_status: string; refunded: boolean }[]>`
      SELECT p.payment_status, d.refunded FROM public.payments p
      JOIN public.dues_payments d ON d.payment_id = p.id WHERE p.id = ${paymentId}`;
    expect(row).toEqual({ payment_status: "refunded", refunded: true });
    expect(await statuses()).toEqual({ ...ALL_USED, eventA: "assigned" });
  });

  it("the TS applyRefund applies the RPC's rule", async () => {
    const { transactionId, paymentId } = await seedPayment({ eventId: ids.eventA, year: null });

    await expect(applyRefund({ db: dbAdmin }, transactionId, ids.org)).resolves.toEqual({ success: true, paymentId });

    expect(await statuses()).toEqual({ ...ALL_USED, eventA: "assigned" });
  });

  it("the admin refund applies the RPC's rule", async () => {
    const { paymentId } = await seedPayment({ eventId: ids.eventB, year: null });
    // A manual (non-Givebutter) payment, so the admin refund skips provider verification.
    await sql()`UPDATE public.payments SET givebutter_transaction_id = NULL WHERE id = ${paymentId}`;

    await applyAdminPaymentOperation(ids.org, ids.admin, { action: "refund", paymentId });

    expect(await statuses()).toEqual({ ...ALL_USED, eventB: "assigned" });
  });
});
