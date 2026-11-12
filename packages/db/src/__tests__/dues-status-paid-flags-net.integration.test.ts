/**
 * Runtime check for 20261110190000_dues_status_paid_flags_net (playa-0i3qp.11.86).
 *
 * A void or manual refund writes a negative dues line with the original dues_type. The
 * paid flags and rv_type in member_dues_status and event_member_dues_status must net those
 * lines, like total_paid already does. A $0 line (a comp) still counts as paid. A Givebutter
 * refund marks the line refunded, which both views already exclude. getAnnualMemberDuesStatus
 * (the year-parameterized annual read) must agree with the views case by case. Each case has an
 * annual copy and an event copy of its lines, so a view that read the other ledger would double.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { getAnnualMemberDuesStatus } from "../queries/payments";
import { withLegacyAnnualSeed } from "../testing/legacy-annual-seed";
import { randomUUID } from "node:crypto";

const hasRls = !!process.env.DATABASE_URL_RLS;
const YEAR = 2043;

type DuesType = "base_dues" | "rv_30amp" | "rv_50amp";

interface Line {
  duesType: DuesType;
  total: number;
  /** Givebutter refund: the line is flagged refunded instead of reversed. */
  refunded?: boolean;
}

interface Case {
  name: string;
  lines: Line[];
  expected: { hasPaidBaseDues: boolean; hasPaidRvDues: boolean; rvType: string | null; totalPaid: number };
}

const CASES: Case[] = [
  {
    name: "full void",
    lines: [
      { duesType: "base_dues", total: 300 },
      { duesType: "base_dues", total: -300 },
    ],
    expected: { hasPaidBaseDues: false, hasPaidRvDues: false, rvType: null, totalPaid: 0 },
  },
  {
    name: "full manual refund",
    lines: [
      { duesType: "base_dues", total: 450 },
      { duesType: "base_dues", total: -200 },
      { duesType: "base_dues", total: -250 },
    ],
    expected: { hasPaidBaseDues: false, hasPaidRvDues: false, rvType: null, totalPaid: 0 },
  },
  {
    name: "partial refund",
    lines: [
      { duesType: "base_dues", total: 300 },
      { duesType: "base_dues", total: -100 },
    ],
    expected: { hasPaidBaseDues: true, hasPaidRvDues: false, rvType: null, totalPaid: 200 },
  },
  {
    name: "$0 comp",
    lines: [{ duesType: "base_dues", total: 0 }],
    expected: { hasPaidBaseDues: true, hasPaidRvDues: false, rvType: null, totalPaid: 0 },
  },
  {
    name: "Givebutter refund",
    lines: [{ duesType: "base_dues", total: 300, refunded: true }],
    expected: { hasPaidBaseDues: false, hasPaidRvDues: false, rvType: null, totalPaid: 0 },
  },
  {
    name: "full RV void",
    lines: [
      { duesType: "rv_30amp", total: 150 },
      { duesType: "rv_30amp", total: -150 },
    ],
    expected: { hasPaidBaseDues: false, hasPaidRvDues: false, rvType: null, totalPaid: 0 },
  },
  {
    name: "30amp refunded, 50amp paid",
    lines: [
      { duesType: "rv_30amp", total: 150 },
      { duesType: "rv_30amp", total: -150 },
      { duesType: "rv_50amp", total: 250 },
    ],
    expected: { hasPaidBaseDues: false, hasPaidRvDues: true, rvType: "rv_50amp", totalPaid: 250 },
  },
  {
    // The member still holds the 30amp comp; the flag follows rv_type, so the two agree.
    name: "$0 30amp comp, 50amp refunded",
    lines: [
      { duesType: "rv_30amp", total: 0 },
      { duesType: "rv_50amp", total: 250 },
      { duesType: "rv_50amp", total: -250 },
    ],
    expected: { hasPaidBaseDues: false, hasPaidRvDues: true, rvType: "rv_30amp", totalPaid: 0 },
  },
  {
    // 50amp wins whenever it qualifies, a comp included, over a paid 30amp.
    name: "30amp paid, unreversed $0 50amp comp",
    lines: [
      { duesType: "rv_30amp", total: 150 },
      { duesType: "rv_50amp", total: 0 },
    ],
    expected: { hasPaidBaseDues: false, hasPaidRvDues: true, rvType: "rv_50amp", totalPaid: 150 },
  },
];

type StatusRow = {
  user_id: string;
  has_paid_base_dues: boolean;
  has_paid_rv_dues: boolean;
  rv_type: string | null;
  total_paid: string;
};

function summarize(row: StatusRow | undefined) {
  return row
    ? {
        hasPaidBaseDues: row.has_paid_base_dues,
        hasPaidRvDues: row.has_paid_rv_dues,
        rvType: row.rv_type,
        totalPaid: Number(row.total_paid),
      }
    : undefined;
}

describe.skipIf(!hasRls)("dues status paid flags net reversal lines (integration)", () => {
  const orgId = randomUUID();
  const eventId = randomUUID();
  const memberIds = new Map(CASES.map((c) => [c.name, randomUUID()]));

  beforeAll(async () => {
    await dbAdmin.execute(sql`
      INSERT INTO organizations (id, name, slug) VALUES (${orgId}, 'Paid flags net', ${`paid-flags-net-${orgId}`})
    `);
    await withLegacyAnnualSeed(dbAdmin, (tx) =>
      tx.execute(sql`INSERT INTO camp_years (org_id, year, status) VALUES (${orgId}, ${YEAR}, 'active')`),
    );
    await dbAdmin.execute(sql`
      INSERT INTO events (id, org_id, slug, name) VALUES (${eventId}, ${orgId}, 'paid-flags-net', 'Paid flags net')
    `);
    for (const c of CASES) {
      const memberId = memberIds.get(c.name) as string;
      await dbAdmin.execute(sql`
        INSERT INTO profiles (id, org_id, referral_code, role, status, first_name, last_name)
        VALUES (${memberId}, ${orgId}, ${memberId.slice(0, 12)}, 'member', 'active', ${c.name}, 'Test')
      `);
      await dbAdmin.execute(sql`
        INSERT INTO event_participations (org_id, event_id, profile_id, status)
        VALUES (${orgId}, ${eventId}, ${memberId}, 'confirmed')
      `);
      // One payment per line, as a void or refund writes its own reversal payment. Each case is
      // seeded twice, as annual lines (event_id NULL) and as the event's lines: since
      // playa-0i3qp.11.103 the annual view counts only the first and the event view only the second.
      for (const lineEventId of [null, eventId]) {
        for (const line of c.lines) {
          const paymentId = randomUUID();
          await dbAdmin.execute(sql`
            INSERT INTO payments (id, org_id, user_id, amount, payment_status, payment_method)
            VALUES (${paymentId}, ${orgId}, ${memberId}, ${line.total}, 'succeeded', 'manual')
          `);
          await dbAdmin.execute(sql`
            INSERT INTO dues_payments (org_id, payment_id, user_id, description, price, total, dues_type, year, event_id, refunded)
            VALUES (${orgId}, ${paymentId}, ${memberId}, ${c.name}, ${line.total}, ${line.total},
              ${line.duesType}::dues_type, ${YEAR}, ${lineEventId}, ${line.refunded ?? false})
          `);
        }
      }
    }
  });

  afterAll(async () => {
    await dbAdmin.execute(sql`DELETE FROM dues_payments WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM payments WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM event_participations WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM events WHERE org_id = ${orgId}`);
    await dbAdmin.execute(sql`DELETE FROM profiles WHERE org_id = ${orgId}`);
    await withLegacyAnnualSeed(dbAdmin, (tx) => tx.execute(sql`DELETE FROM camp_years WHERE org_id = ${orgId}`));
    await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
  });

  async function annualRows() {
    const rows = await dbAdmin.execute<StatusRow>(sql`
      SELECT user_id, has_paid_base_dues, has_paid_rv_dues, rv_type, total_paid
      FROM public.member_dues_status WHERE org_id = ${orgId}
    `);
    return new Map(rows.map((row) => [row.user_id, row]));
  }

  async function eventRows() {
    const rows = await dbAdmin.execute<StatusRow>(sql`
      SELECT user_id, has_paid_base_dues, has_paid_rv_dues, rv_type, total_paid
      FROM public.event_member_dues_status WHERE org_id = ${orgId} AND event_id = ${eventId}
    `);
    return new Map(rows.map((row) => [row.user_id, row]));
  }

  it.each(CASES)("member_dues_status: $name", async (c) => {
    const rows = await annualRows();
    expect(summarize(rows.get(memberIds.get(c.name) as string))).toEqual(c.expected);
  });

  it.each(CASES)("event_member_dues_status: $name", async (c) => {
    const rows = await eventRows();
    expect(summarize(rows.get(memberIds.get(c.name) as string))).toEqual(c.expected);
  });

  // getAnnualMemberDuesStatus repeats the annual view's rules for any year; for the active year it
  // must return exactly what the view does.
  it.each(CASES)("getAnnualMemberDuesStatus matches the view: $name", async (c) => {
    const row = await getAnnualMemberDuesStatus(orgId, memberIds.get(c.name) as string, YEAR);
    expect(
      row && {
        hasPaidBaseDues: row.hasPaidBaseDues,
        hasPaidRvDues: row.hasPaidRvDues,
        rvType: row.rvType,
        totalPaid: Number(row.totalPaid),
      },
    ).toEqual(c.expected);
  });

  it("both views stay security_invoker after the replace", async () => {
    const rows = await dbAdmin.execute<{ relname: string; invoker: boolean }>(sql`
      SELECT c.relname, coalesce(c.reloptions @> ARRAY['security_invoker=true'], false) AS invoker
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname IN ('member_dues_status', 'event_member_dues_status')
      ORDER BY c.relname
    `);
    expect(rows).toEqual([
      { relname: "event_member_dues_status", invoker: true },
      { relname: "member_dues_status", invoker: true },
    ]);
  });
});
