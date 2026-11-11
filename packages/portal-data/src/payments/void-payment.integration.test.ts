// @vitest-environment node

/**
 * playa-0i3qp.11.78: voiding a manual dues payment, against an isolated local Postgres.
 *
 *   - the void's negative rows net the payment out of the event dues views, the original stays
 *     `succeeded`, and an active member is demoted by the refund's rule;
 *   - a voided payment cannot be voided again or refunded;
 *   - a provider payment cannot be voided;
 *   - a void and a refund of one payment at the same time: exactly one succeeds, no deadlock;
 *   - a void of a payment someone else paid, racing that payer's next manual payment: no deadlock;
 *   - refunds and voids of a base+RV payment reverse each dues type, booked to the payer (.11.87).
 *
 * The refund writer here follows apps/portal recordRefund: the ledger locks, the balance cap from
 * the member's ledger, the member and payer profile locks, then the refund rows, in one transaction.
 */

import { dbAdmin } from "@playa-os/db/client";
import { payments } from "@playa-os/db/schema";
import { withLegacyAnnualSeed } from "@playa-os/db/testing/legacy-annual-seed";
import { ConflictError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { and, eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildRefundablePaymentOptions } from "../billing/refund-ledger";
import { REFUND_THROUGH_REFUND_ACTION, updateDuesRecord } from "../dues/admin";
import { applyAdminPaymentOperation } from "./admin";
import { getMemberDuesBalance } from "./dues-scope";
import { insertManualReversal, reversibleDuesLines } from "./manual-reversal";
import { readMemberRefundLedger } from "./member-refund-ledger";
import { lockMemberRefundLedger, lockRefundProfiles } from "./refund-locks";
import { toCents } from "./reversal-allocation";
import { voidManualPayment } from "./void-payment";
import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));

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

const YEAR = 2041;
const DUES = 250;
const ids = {
  org: randomUUID(),
  admin: randomUUID(),
  member: randomUUID(),
  // Payers that sort before and after the member: a manual payment locks payer and recipient in id
  // order, and the void must take them in the same order either way.
  payerLow: `00000000-0000-4000-8000-${randomUUID().slice(-12)}`,
  payerHigh: `ffffffff-ffff-4fff-bfff-${randomUUID().slice(-12)}`,
  event: randomUUID(),
  tier: randomUUID(),
};
const LEDGER = { year: YEAR, eventId: ids.event };

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function memberStatus() {
  const [row] = await sql()<{ status: string }[]>`
    SELECT status FROM public.profiles WHERE org_id = ${ids.org} AND id = ${ids.member}`;
  return row?.status;
}

/** The admin records a manual check for the member's dues, paid by `payerId`. */
function recordManual(payerId: string) {
  return applyAdminPaymentOperation(
    ids.org,
    ids.admin,
    {
      action: "manual_payment",
      payerId,
      ...(payerId === ids.member ? {} : { paidForUserId: ids.member }),
      amount: DUES,
      method: "check",
    },
    LEDGER,
  );
}

/** Record a manual cash payment of the member's dues; returns its payment id. */
async function payManually(payerId: string = ids.member) {
  await recordManual(payerId);
  const [row] = await sql()<{ id: string }[]>`
    SELECT id FROM public.payments WHERE org_id = ${ids.org} AND amount > 0 ORDER BY created_at DESC LIMIT 1`;
  if (!row) throw new Error("manual payment not recorded");
  return row.id;
}

function voidIt(paymentId: string) {
  return voidManualPayment({
    orgId: ids.org,
    actorProfileId: ids.admin,
    memberId: ids.member,
    paymentId,
    ledger: LEDGER,
    reason: "Check bounced",
    notes: "",
    revertStatus: true,
  });
}

/** recordRefund's transaction: its locks, the balance cap, then the refund rows (playa-0i3qp.11.87). */
function refund(paymentId: string, amount: number) {
  return dbAdmin.transaction(async (tx) => {
    await lockMemberRefundLedger(tx, ids.org, ids.member, LEDGER);
    const rows = await readMemberRefundLedger(tx, ids.org, ids.member, LEDGER);
    const option = buildRefundablePaymentOptions(rows).find((candidate) => candidate.paymentId === paymentId);
    if (!option || amount > option.remainingRefundable) throw new Error("not refundable");
    const [original] = await tx
      .select({ userId: payments.userId })
      .from(payments)
      .where(and(eq(payments.orgId, ids.org), eq(payments.id, paymentId)));
    const payerId = original?.userId ?? ids.member;
    await lockRefundProfiles(tx, ids.org, ids.member, [payerId]);
    await insertManualReversal(tx, {
      orgId: ids.org,
      memberId: ids.member,
      payerId,
      ledger: LEDGER,
      amountCents: toCents(amount),
      lines: reversibleDuesLines(rows, paymentId, toCents(option.remainingRefundable)),
      payment: {
        paymentMethod: "refund",
        paymentDate: new Date().toISOString(),
        rawWebhookData: { manual: true, refund: true, original_payment_id: paymentId },
      },
      line: { itemType: "refund", description: "Refund" },
    });
  });
}

/** A manual check from `payerId` covering base dues plus an RV fee, as two dues lines. */
async function payBaseAndRv(payerId: string) {
  const [payment] = await sql()<{ id: string }[]>`
    INSERT INTO public.payments (org_id, user_id, amount, payment_method, payment_status, payment_date, raw_webhook_data)
    VALUES (${ids.org}, ${payerId}, 320, 'check', 'succeeded', now(), ${sql().json({ manual: true })})
    RETURNING id`;
  if (!payment) throw new Error("payment not inserted");
  await sql()`INSERT INTO public.dues_payments (org_id, payment_id, user_id, paid_by_user_id, description, item_type,
      price, discount, total, quantity, category, dues_type, event_id)
    VALUES
      (${ids.org}, ${payment.id}, ${ids.member}, ${payerId}, 'Base dues', 'dues', 200, 0, 200, 1, 'base_dues', 'base_dues', ${ids.event}),
      (${ids.org}, ${payment.id}, ${ids.member}, ${payerId}, 'RV 30A', 'dues', 120, 0, 120, 1, 'rv_dues', 'rv_30amp', ${ids.event})`;
  return payment.id;
}

/** The member's ledger net by dues type. */
async function netByType() {
  const rows = await sql()<{ dues_type: string; net: string }[]>`
    SELECT dues_type::text, sum(total)::text AS net FROM public.dues_payments
    WHERE org_id = ${ids.org} AND user_id = ${ids.member} GROUP BY dues_type ORDER BY dues_type`;
  return Object.fromEntries(rows.map((row) => [row.dues_type, Number(row.net)]));
}

/** Drizzle wraps the Postgres error; its SQLSTATE (40P01 on a deadlock) is on `cause`. */
function sqlState(reason: unknown) {
  return (reason as { cause?: { code?: string } }).cause?.code;
}

describe.skipIf(!client)("void a mistaken manual payment (playa-0i3qp.11.78)", () => {
  beforeAll(async () => {
    await withLegacyAnnualSeed(sql(), async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Void payment', ${`void-payment-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, 'admin', 'active'),
        (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'approved'),
        (${ids.payerLow}, ${ids.org}, ${ids.payerLow.slice(-12)}, 'member', 'active'),
        (${ids.payerHigh}, ${ids.org}, ${ids.payerHigh.slice(-12)}, 'member', 'active')`;
      await tx`INSERT INTO public.camp_years (org_id, year, status) VALUES (${ids.org}, ${YEAR}, 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, start_date)
        VALUES (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', ${`${YEAR}-08-25`})`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status)
        VALUES (${ids.org}, ${ids.event}, ${ids.member}, 'confirmed')`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year)
        VALUES (${ids.tier}, ${ids.org}, ${ids.event}, 'base_dues', 'Burn dues', ${DUES}, ${YEAR})`;
    });
    await applyAdminPaymentOperation(ids.org, ids.admin, {
      action: "assign_fee",
      memberId: ids.member,
      feeTierId: ids.tier,
      feeType: "base",
    });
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

  it("nets the payment out of the dues views, keeps the original, and demotes the member", async () => {
    const paymentId = await payManually();
    expect(await memberStatus()).toBe("active");
    expect((await getMemberDuesBalance(ids.org, ids.member, LEDGER))?.paymentStatus).toBe("paid");

    await expect(voidIt(paymentId)).resolves.toMatchObject({ amount: DUES, demoted: true });

    const balance = await getMemberDuesBalance(ids.org, ids.member, LEDGER);
    expect(Number(balance?.amountPaid ?? 0)).toBe(0);
    expect(balance?.paymentStatus).toBe("unpaid");
    expect(await memberStatus()).toBe("approved");
    const rows = await sql()<{ id: string; amount: string; payment_status: string; raw: Record<string, unknown> }[]>`
      SELECT id, amount::text, payment_status, raw_webhook_data AS raw
      FROM public.payments WHERE org_id = ${ids.org} ORDER BY amount DESC`;
    expect(rows.map((row) => [row.amount, row.payment_status])).toEqual([
      ["250.00", "succeeded"],
      ["-250.00", "succeeded"],
    ]);
    expect(rows[1]?.raw).toMatchObject({
      void: true,
      original_payment_id: paymentId,
      voided_by_profile_id: ids.admin,
      reason: "Check bounced",
    });
  });

  it("void of a base+RV payment zeroes both types (playa-0i3qp.11.87)", async () => {
    const paymentId = await payBaseAndRv(ids.payerLow);

    await expect(voidIt(paymentId)).resolves.toMatchObject({ amount: 320 });

    expect(await netByType()).toEqual({ base_dues: 0, rv_30amp: 0 });
    const reversal = await sql()<{ user_id: string; paid_by: string | null; dues_type: string; total: string }[]>`
      SELECT p.user_id, dp.paid_by_user_id AS paid_by, dp.dues_type::text, dp.total::text
      FROM public.payments p JOIN public.dues_payments dp ON dp.payment_id = p.id
      WHERE p.org_id = ${ids.org} AND p.raw_webhook_data->>'original_payment_id' = ${paymentId}
      ORDER BY dp.dues_type`;
    expect(reversal).toEqual([
      { user_id: ids.payerLow, paid_by: ids.payerLow, dues_type: "base_dues", total: "-200.00" },
      { user_id: ids.payerLow, paid_by: ids.payerLow, dues_type: "rv_30amp", total: "-120.00" },
    ]);
  });

  it("splits refunds of a base+RV payment by type, then voids what each type has left", async () => {
    const paymentId = await payBaseAndRv(ids.payerHigh);

    await refund(paymentId, 80);
    expect(await netByType()).toEqual({ base_dues: 150, rv_30amp: 90 });
    await refund(paymentId, 40);
    expect(await netByType()).toEqual({ base_dues: 125, rv_30amp: 75 });
    await expect(voidIt(paymentId)).resolves.toMatchObject({ amount: 200 });
    expect(await netByType()).toEqual({ base_dues: 0, rv_30amp: 0 });
  });

  it("refuses a second void and any refund of a voided payment", async () => {
    const paymentId = await payManually();
    await voidIt(paymentId);

    await expect(voidIt(paymentId)).rejects.toBeInstanceOf(ConflictError);
    await expect(refund(paymentId, 1)).rejects.toThrow("not refundable");
  });

  it("refuses a dues status patch on the void row and on the voided original, keeping the ledger netted", async () => {
    const paymentId = await payManually();
    await voidIt(paymentId);
    const [reversal] = await sql()<{ id: string }[]>`
      SELECT id FROM public.payments WHERE org_id = ${ids.org} AND raw_webhook_data->>'original_payment_id' = ${paymentId}`;
    if (!reversal) throw new Error("void row missing");

    // PATCH /api/v1/dues/{id} and the embed admin route both call updateDuesRecord. No dues edit
    // marks a payment refunded (playa-0i3qp.11.2.53), so both are refused before the reversal check.
    await expect(updateDuesRecord(dbAdmin, ids.org, reversal.id, { paymentStatus: "refunded" })).rejects.toThrow(
      REFUND_THROUGH_REFUND_ACTION,
    );
    await expect(updateDuesRecord(dbAdmin, ids.org, paymentId, { paymentStatus: "refunded" })).rejects.toThrow(
      REFUND_THROUGH_REFUND_ACTION,
    );

    const statuses = await sql()<{ payment_status: string }[]>`
      SELECT payment_status FROM public.payments WHERE org_id = ${ids.org}`;
    expect(statuses.map((row) => row.payment_status)).toEqual(["succeeded", "succeeded"]);
    expect(Number((await getMemberDuesBalance(ids.org, ids.member, LEDGER))?.amountPaid ?? 0)).toBe(0);
  });

  it("refuses to void a provider payment", async () => {
    const [payment] = await sql()<{ id: string }[]>`
      INSERT INTO public.payments (org_id, user_id, amount, payment_method, payment_status, payment_date,
        givebutter_transaction_id, raw_webhook_data)
      VALUES (${ids.org}, ${ids.member}, ${DUES}, 'givebutter', 'succeeded', now(), ${`gb-${randomUUID()}`},
        ${sql().json({ manual: true })})
      RETURNING id`;
    await sql()`INSERT INTO public.dues_payments (org_id, payment_id, user_id, description, item_type, price,
        discount, total, quantity, category, dues_type, event_id)
      VALUES (${ids.org}, ${payment?.id ?? ""}, ${ids.member}, 'Ticket', 'ticket', ${DUES}, 0, ${DUES}, 1,
        'base_dues', 'base_dues', ${ids.event})`;

    await expect(voidIt(payment?.id ?? "")).rejects.toBeInstanceOf(ValidationError);
  });

  it("lets exactly one of a concurrent void and refund of one payment succeed, without a deadlock", async () => {
    for (let round = 0; round < 3; round++) {
      await sql()`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await sql()`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      const paymentId = await payManually();

      const results = await Promise.allSettled([voidIt(paymentId), refund(paymentId, DUES)]);

      const failures = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
      expect(failures).toHaveLength(1);
      expect(failures.map((f) => sqlState(f.reason))).not.toContain("40P01");
      const balance = await getMemberDuesBalance(ids.org, ids.member, LEDGER);
      // Only one reversal landed: the payment is netted once, never twice.
      expect(Number(balance?.amountPaid ?? 0)).toBe(0);
      const [row] = await sql()<{ reversals: number }[]>`
        SELECT count(*)::int AS reversals FROM public.payments WHERE org_id = ${ids.org} AND amount < 0`;
      expect(row?.reversals).toBe(1);
    }
  });

  /** Wait until another backend in this database is blocked on a row lock (up to 5 s). */
  async function waitForLockWait() {
    for (let attempt = 0; attempt < 50; attempt++) {
      const [row] = await sql()<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()`;
      if ((row?.waiting ?? 0) > 0) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error("the void never waited on a lock");
  }

  // A manual payment (applyAdminPaymentOperation) takes the org KEY SHARE, then payer and recipient
  // FOR UPDATE in id order. The transaction below holds those locks in that order and pauses between
  // the two profiles until the void is blocked, which is the interleaving that deadlocked a void that
  // held the member before it took the payer's key share.
  it.each([
    ["sorts before", ids.payerLow],
    ["sorts after", ids.payerHigh],
  ])("does not deadlock with a manual payment by a payer who %s the member", async (_order, payerId) => {
    const paymentId = await payManually(payerId);
    const [first, second] = [payerId, ids.member].sort();
    let voiding: Promise<unknown> = Promise.resolve();

    const manual = sql().begin(async (tx) => {
      await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR KEY SHARE`;
      await tx`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${first ?? ""} FOR UPDATE`;
      voiding = voidIt(paymentId);
      await waitForLockWait();
      await tx`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${second ?? ""} FOR UPDATE`;
    });
    const results = await Promise.allSettled([
      manual,
      (async () => {
        await manual.catch(() => undefined);
        return voiding;
      })(),
    ]);

    const failures = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(failures.map((f) => sqlState(f.reason) ?? (f.reason as { code?: string }).code ?? String(f.reason))).toEqual(
      [],
    );
    const rows = await sql()<{ user_id: string; amount: string }[]>`
      SELECT user_id, amount::text FROM public.payments WHERE org_id = ${ids.org} ORDER BY amount`;
    // The reversal is the payer's, like the payment it reverses.
    expect(rows).toEqual([
      { user_id: payerId, amount: "-250.00" },
      { user_id: payerId, amount: "250.00" },
    ]);
  });
});
