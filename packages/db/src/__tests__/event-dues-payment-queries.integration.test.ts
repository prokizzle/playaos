// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { listEventDuesPayments } from "../queries/payments";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_DUES_PAYMENT_QUERY_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_DUES_PAYMENT_QUERY_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const ids = {
  org: randomUUID(),
  otherOrg: randomUUID(),
  mainProfile: randomUUID(),
  regionalProfile: randomUUID(),
  payerProfile: randomUUID(),
  otherProfile: randomUUID(),
  mainEvent: randomUUID(),
  regionalEvent: randomUUID(),
  otherEvent: randomUUID(),
  sharedPayment: randomUUID(),
  otherPayment: randomUUID(),
  mainLine: randomUUID(),
  regionalLine: randomUUID(),
  regionalYearlessLine: randomUUID(),
  otherLine: randomUUID(),
};

describe.skipIf(!client)("event dues payment query", () => {
  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.dues_payments WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.payments WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.events WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.profiles WHERE org_id IN (${ids.org}, ${ids.otherOrg})`;
      await tx`DELETE FROM public.organizations WHERE id IN (${ids.org}, ${ids.otherOrg})`;
    });
    await client.end();
  });

  it("returns same-year event lines separately without attributing the shared payment total", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");

    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES
        (${ids.org}, 'Synthetic Event Dues Org', ${`event-dues-${ids.org}`}),
        (${ids.otherOrg}, 'Synthetic Other Dues Org', ${`event-dues-${ids.otherOrg}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.mainEvent}, ${ids.org}, 'main-event', 'Main Event', 'published', '2037-08-01', '2037-08-07', 'UTC'),
        (${ids.regionalEvent}, ${ids.org}, 'regional-event', 'Regional Event', 'published', '2037-05-01', '2037-05-02', 'UTC'),
        (${ids.otherEvent}, ${ids.otherOrg}, 'other-event', 'Other Org Event', 'published', '2037-05-01', '2037-05-02', 'UTC')`;
      await tx`INSERT INTO public.profiles (id, org_id, first_name, last_name, referral_code, role, status) VALUES
        (${ids.mainProfile}, ${ids.org}, 'Main', 'Recipient', ${ids.mainProfile.slice(0, 12)}, 'member', 'active'),
        (${ids.regionalProfile}, ${ids.org}, 'Regional', 'Recipient', ${ids.regionalProfile.slice(0, 12)}, 'member', 'active'),
        (${ids.payerProfile}, ${ids.org}, 'Separate', 'Payer', ${ids.payerProfile.slice(0, 12)}, 'member', 'active'),
        (${ids.otherProfile}, ${ids.otherOrg}, 'Other', 'Payer', ${ids.otherProfile.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.payments (id, org_id, amount, payment_status, payment_date, payment_method) VALUES
        (${ids.sharedPayment}, ${ids.org}, 100, 'succeeded', '2037-04-01T12:00:00Z', 'card'),
        (${ids.otherPayment}, ${ids.otherOrg}, 50, 'succeeded', '2037-04-01T12:00:00Z', 'card')`;
      await tx`INSERT INTO public.dues_payments (id, org_id, event_id, payment_id, user_id, paid_by_user_id, description, price, total, dues_type, year) VALUES
        (${ids.mainLine}, ${ids.org}, ${ids.mainEvent}, ${ids.sharedPayment}, ${ids.mainProfile}, ${ids.payerProfile}, 'Main event dues', 35, 35, 'base_dues', 2037),
        (${ids.regionalLine}, ${ids.org}, ${ids.regionalEvent}, ${ids.sharedPayment}, ${ids.regionalProfile}, ${ids.payerProfile}, 'Regional dues', 30, 30, 'base_dues', 2037),
        (${ids.regionalYearlessLine}, ${ids.org}, ${ids.regionalEvent}, ${ids.sharedPayment}, ${ids.regionalProfile}, ${ids.payerProfile}, 'Regional yearless dues', 35, 35, 'base_dues', NULL),
        (${ids.otherLine}, ${ids.otherOrg}, ${ids.otherEvent}, ${ids.otherPayment}, ${ids.otherProfile}, ${ids.otherProfile}, 'Other org dues', 50, 50, 'base_dues', 2037)`;
    });

    const mainLines = await listEventDuesPayments(ids.org, ids.mainEvent, {
      duesType: "base_dues",
    });
    const regionalLines = await listEventDuesPayments(ids.org, ids.regionalEvent, {
      userId: ids.regionalProfile,
    });
    const crossOrgLines = await listEventDuesPayments(ids.org, ids.otherEvent);

    expect(mainLines.map((line) => [line.id, line.total, line.userId, line.paidByName])).toEqual([
      [ids.mainLine, "35.00", ids.mainProfile, "Separate Payer"],
    ]);
    expect(regionalLines.map((line) => [line.id, line.total, line.userId]).sort()).toEqual(
      [
        [ids.regionalLine, "30.00", ids.regionalProfile],
        [ids.regionalYearlessLine, "35.00", ids.regionalProfile],
      ].sort(),
    );
    expect(mainLines[0]?.paymentId).toBe(ids.sharedPayment);
    expect(regionalLines.every((line) => line.paymentId === ids.sharedPayment)).toBe(true);
    expect(mainLines[0]).not.toHaveProperty("amount");
    expect(regionalLines.every((line) => !Object.hasOwn(line, "amount"))).toBe(true);
    expect(crossOrgLines).toEqual([]);
  });
});
