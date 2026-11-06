// @vitest-environment node

/**
 * Regression: assigning an event fee tier through the admin finance operation must write an event
 * assignment (event_id set) that event_user_payment_status counts. It used to upsert an annual
 * (event_id NULL) row, which every event projection ignores (ADR-129, ADR-132). Two events in the
 * same year must not see each other's assignment.
 */

import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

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
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const YEAR = 2038;
const ids = {
  org: randomUUID(),
  admin: randomUUID(),
  member: randomUUID(),
  event: randomUUID(),
  otherEvent: randomUUID(),
  eventTier: randomUUID(),
};

async function statusRow(eventId: string) {
  if (!client) throw new Error("no client");
  const [row] = await client`SELECT amount_owed, payment_status FROM public.event_user_payment_status
    WHERE org_id = ${ids.org} AND event_id = ${eventId} AND user_id = ${ids.member}`;
  return row;
}

describe.skipIf(!client)("assign_fee with an event fee tier (integration)", () => {
  beforeAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Assign event fee', ${`assign-event-fee-${ids.org}`})`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status) VALUES
        (${ids.admin}, ${ids.org}, ${ids.admin.slice(0, 12)}, 'admin', 'active'),
        (${ids.member}, ${ids.org}, ${ids.member.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, start_date) VALUES
        (${ids.event}, ${ids.org}, ${`burn-${ids.event}`}, 'Burn', ${`${YEAR}-08-25`}),
        (${ids.otherEvent}, ${ids.org}, ${`retreat-${ids.otherEvent}`}, 'Retreat', ${`${YEAR}-04-10`})`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status) VALUES
        (${ids.org}, ${ids.event}, ${ids.member}, 'confirmed'),
        (${ids.org}, ${ids.otherEvent}, ${ids.member}, 'confirmed')`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year)
        VALUES (${ids.eventTier}, ${ids.org}, ${ids.event}, 'base_dues', 'Burn dues', 400, ${YEAR})`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.fee_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.fee_tiers WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("writes an event assignment that only that event's payment status counts", async () => {
    if (!client) return;
    await applyAdminPaymentOperation(ids.org, ids.admin, {
      action: "assign_fee",
      memberId: ids.member,
      feeTierId: ids.eventTier,
      feeType: "base",
    });

    const assignments = await client`SELECT event_id, year FROM public.fee_assignments
      WHERE org_id = ${ids.org} AND user_id = ${ids.member}`;
    expect(assignments).toEqual([{ event_id: ids.event, year: null }]);

    expect(await statusRow(ids.event)).toMatchObject({ amount_owed: "400.00", payment_status: "unpaid" });
    const other = await statusRow(ids.otherEvent);
    expect(other?.amount_owed ?? null).toBeNull();
  });

  it("reassigning the same tier updates the event assignment instead of adding a row", async () => {
    if (!client) return;
    await applyAdminPaymentOperation(
      ids.org,
      ids.admin,
      { action: "assign_fee", memberId: ids.member, feeTierId: ids.eventTier, feeType: "base" },
      { year: YEAR, eventId: ids.event },
    );
    const [{ count }] = await client`SELECT count(*)::int AS count FROM public.fee_assignments
      WHERE org_id = ${ids.org} AND user_id = ${ids.member}`;
    expect(count).toBe(1);
  });
});
