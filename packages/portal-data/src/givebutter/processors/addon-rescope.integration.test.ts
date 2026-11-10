// @vitest-environment node

import { sql } from "drizzle-orm";
/**
 * A Givebutter replay that rescopes its payment takes back that payment's add-on credits in the
 * old scope, and nothing else (playa-0i3qp.11.9). The row filter is the whole behaviour, so this
 * runs the real statements against Postgres. Runs only against an isolated local Supabase
 * database: set REQUIRE_ADDON_RESCOPE_TESTS=1.
 */
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

const logger = vi.hoisted(() => ({ logError: vi.fn(), logWarning: vi.fn() }));
vi.mock("@playa-os/portal-infra/errors/logger", () => logger);

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_ADDON_RESCOPE_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_ADDON_RESCOPE_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const ids = {
  org: randomUUID(),
  member: randomUUID(),
  eventA: randomUUID(),
  eventB: randomUUID(),
  credited: randomUUID(),
  attested: randomUUID(),
  refunded: randomUUID(),
  otherPayment: randomUUID(),
  swapped: randomUUID(),
  payer: randomUUID(),
};
const CREDITED_REF = `Credited ${ids.org}`;
const TXN = `txn-${ids.org}`;
const OTHER_TXN = `other-${ids.org}`;

const { dbAdmin } = await import("@playa-os/db/client");
const { logRevokedAddOnCredits, revokeRescopedAddOnCredits } = await import("./addon-rescope");

interface Row {
  add_on_id: string;
  event_id: string | null;
  year: number | null;
  status: string;
  source: string;
  external_transaction_ref: string | null;
}

async function rows(): Promise<Row[]> {
  if (!client) return [];
  return client<Row[]>`SELECT add_on_id, event_id, year, status, source, external_transaction_ref
    FROM public.member_add_ons WHERE org_id = ${ids.org} ORDER BY add_on_id`;
}

const rowFor = (all: Row[], addOnId: string) => all.find((row) => row.add_on_id === addOnId);

/** The old scope: this payment credited and stamped add-ons on event A; another payment did too. */
async function seedOldScope() {
  if (!client) return;
  await client`DELETE FROM public.member_add_ons WHERE org_id = ${ids.org}`;
  await client`INSERT INTO public.member_add_ons
      (org_id, event_id, member_id, add_on_id, status, source, external_transaction_ref, year, purchased_at, refunded_at)
    VALUES
      (${ids.org}, ${ids.eventA}, ${ids.member}, ${ids.credited}, 'purchased', 'webhook', ${TXN}, NULL, now(), NULL),
      (${ids.org}, ${ids.eventA}, ${ids.member}, ${ids.attested}, 'purchased', 'admin_attestation', ${TXN}, NULL, now(), NULL),
      (${ids.org}, ${ids.eventA}, ${ids.member}, ${ids.refunded}, 'refunded', 'webhook', ${TXN}, NULL, now(), now()),
      (${ids.org}, ${ids.eventA}, ${ids.member}, ${ids.otherPayment}, 'purchased', 'webhook', ${OTHER_TXN}, NULL, now(), NULL)`;
}

function revoke(scope: Parameters<typeof revokeRescopedAddOnCredits>[1]["scope"]) {
  return dbAdmin
    .transaction((tx) =>
      revokeRescopedAddOnCredits(tx, { orgId: ids.org, transactionRef: TXN, payerId: ids.member, scope }),
    )
    .then(logRevokedAddOnCredits);
}

describe.skipIf(!client)("revokeRescopedAddOnCredits — isolated local Supabase (playa-0i3qp.11.9)", () => {
  beforeAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${ids.org}, 'Rescope Camp', ${`rescope-${ids.org}`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES (${ids.member}, ${`rescope-${ids.member}@rescope.invalid`})`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status, first_name, last_name, email)
        VALUES (${ids.member}, ${ids.org}, ${ids.member}, ${ids.member.slice(0, 12)}, 'member', 'active', 'Ada', '',
          ${`rescope-${ids.member}@rescope.invalid`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES (${ids.payer}, ${`rescope-${ids.payer}@rescope.invalid`})`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status, first_name, last_name, email)
        VALUES (${ids.payer}, ${ids.org}, ${ids.payer}, ${ids.payer.slice(0, 12)}, 'member', 'active', 'Bea', '',
          ${`rescope-${ids.payer}@rescope.invalid`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone) VALUES
        (${ids.eventA}, ${ids.org}, 'event-a', 'Event A', 'published', '2047-08-25', '2047-09-01', 'UTC'),
        (${ids.eventB}, ${ids.org}, 'event-b', 'Event B', 'published', '2047-06-01', '2047-06-02', 'UTC')`;
      await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response) VALUES
        (${ids.org}, ${ids.eventA}, ${ids.member}, 'confirmed', 'attending'),
        (${ids.org}, ${ids.eventB}, ${ids.member}, 'confirmed', 'attending')`;
      // Reusable definitions, so one add-on can be selected in either event.
      await tx`INSERT INTO public.add_ons (id, org_id, event_id, name, display_name, purchase_method, year) VALUES
        (${ids.credited}, ${ids.org}, NULL, 'rescope-credited', 'Credited', 'givebutter', NULL),
        (${ids.swapped}, ${ids.org}, NULL, 'rescope-swapped', 'Swapped', 'givebutter', NULL),
        (${ids.attested}, ${ids.org}, NULL, 'rescope-attested', 'Attested', 'givebutter', NULL),
        (${ids.refunded}, ${ids.org}, NULL, 'rescope-refunded', 'Refunded', 'givebutter', NULL),
        (${ids.otherPayment}, ${ids.org}, NULL, 'rescope-other', 'Other payment', 'givebutter', NULL)`;
      await tx`UPDATE public.add_ons SET external_ref = ${CREDITED_REF} WHERE id = ${ids.credited}`;
    });
  });

  beforeEach(async () => {
    logger.logWarning.mockReset();
    if (client) {
      await client`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await client`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
    }
    await seedOldScope();
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.member_add_ons WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.add_ons WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      await tx`DELETE FROM auth.users WHERE id IN (${ids.member}, ${ids.payer})`;
    });
    await client.end();
  });

  it.each([
    ["moves to another event", { eventId: "" }],
    ["becomes annual", { eventId: null, year: 2047 }],
    ["becomes unresolved", null],
  ] as const)("revokes only this payment's purchased old-scope credits when attribution %s", async (_name, raw) => {
    const scope = raw && raw.eventId === "" ? { eventId: ids.eventB } : raw;

    await revoke(scope);

    const after = await rows();
    // The credit this payment granted is gone.
    expect(rowFor(after, ids.credited)).toBeUndefined();
    // An admin attestation keeps its status; only the payment link is dropped.
    expect(rowFor(after, ids.attested)).toMatchObject({
      status: "purchased",
      source: "admin_attestation",
      external_transaction_ref: null,
      event_id: ids.eventA,
    });
    // A refunded row and another payment's credit are never touched.
    expect(rowFor(after, ids.refunded)).toMatchObject({ status: "refunded", external_transaction_ref: TXN });
    expect(rowFor(after, ids.otherPayment)).toMatchObject({ status: "purchased", external_transaction_ref: OTHER_TXN });
    expect(logger.logWarning).toHaveBeenCalledTimes(2);
    expect(logger.logWarning).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        extra: expect.objectContaining({
          event: "addon_credit_revoked",
          orgId: ids.org,
          userId: ids.member,
          addOnId: ids.credited,
          oldScope: { eventId: ids.eventA, year: null },
          newScope: scope === null ? "unresolved" : scope.eventId ? { eventId: ids.eventB } : { year: 2047 },
          revoke: "deleted",
          transactionRef: TXN,
        }),
      }),
    );
  });

  it("is a no-op on a second replay", async () => {
    await revoke({ eventId: ids.eventB });
    const once = await rows();
    logger.logWarning.mockReset();

    await revoke({ eventId: ids.eventB });

    expect(await rows()).toEqual(once);
    expect(logger.logWarning).not.toHaveBeenCalled();
  });

  it("keeps credits already in the payment's scope", async () => {
    await revoke({ eventId: ids.eventA });

    expect(await rows()).toHaveLength(4);
    expect(logger.logWarning).not.toHaveBeenCalled();
  });

  it("hands a shared credit back to the other payment that still pays for it (#2407 review)", async () => {
    if (!client) return;
    // An earlier payment bought the same add-on for event A; the credit upsert stamped the shared
    // row with this (later) payment. Rescoping this payment must not take the earlier one's credit.
    const earlierTxn = `earlier-${ids.org}`;
    const [earlier] = await client<{ id: string }[]>`
      INSERT INTO public.payments (org_id, user_id, amount, payment_method, payment_status, payment_date,
        givebutter_transaction_id)
      VALUES (${ids.org}, ${ids.member}, 40, 'givebutter', 'succeeded', now() - interval '1 day', ${earlierTxn})
      RETURNING id`;
    await client`INSERT INTO public.dues_payments (org_id, payment_id, user_id, paid_by_user_id, description,
        item_type, price, discount, total, quantity, category, event_id)
      VALUES (${ids.org}, ${earlier?.id ?? ""}, ${ids.member}, ${ids.member}, ${CREDITED_REF}, 'item', 40, 0, 40, 1,
        'other', ${ids.eventA})`;

    await revoke({ eventId: ids.eventB });

    expect(rowFor(await rows(), ids.credited)).toMatchObject({
      status: "purchased",
      event_id: ids.eventA,
      external_transaction_ref: earlierTxn,
    });
    expect(logger.logWarning).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        extra: expect.objectContaining({ addOnId: ids.credited, revoke: "relinked" }),
      }),
    );
  });

  it("does not keep a credit alive on a payment someone else paid for the member (#2407 review)", async () => {
    if (!client) return;
    // Another payer bought the member a ticket line naming the same add-on: user_id is the member
    // (the attendee), paid_by_user_id is the payer. That payment credited its payer, not the
    // member, so it cannot keep the member's credit.
    const giftTxn = `gift-${ids.org}`;
    const [gift] = await client<{ id: string }[]>`
      INSERT INTO public.payments (org_id, user_id, amount, payment_method, payment_status, payment_date,
        givebutter_transaction_id)
      VALUES (${ids.org}, ${ids.payer}, 40, 'givebutter', 'succeeded', now() - interval '1 day', ${giftTxn})
      RETURNING id`;
    await client`INSERT INTO public.dues_payments (org_id, payment_id, user_id, paid_by_user_id, description,
        item_type, price, discount, total, quantity, category, event_id)
      VALUES (${ids.org}, ${gift?.id ?? ""}, ${ids.member}, ${ids.payer}, ${CREDITED_REF}, 'ticket', 40, 0, 40, 1,
        'other', ${ids.eventA})`;

    await revoke({ eventId: ids.eventB });

    expect(rowFor(await rows(), ids.credited)).toBeUndefined();
  });

  it("serializes two replays that swap one add-on between events, so neither deadlocks (#2407 review)", async () => {
    if (!client) return;
    const [first, second] = [`swap-a-${ids.org}`, `swap-b-${ids.org}`];
    await client`DELETE FROM public.member_add_ons WHERE org_id = ${ids.org}`;
    await client`INSERT INTO public.member_add_ons
        (org_id, event_id, member_id, add_on_id, status, source, external_transaction_ref, purchased_at)
      VALUES
        (${ids.org}, ${ids.eventA}, ${ids.member}, ${ids.swapped}, 'purchased', 'webhook', ${first}, now()),
        (${ids.org}, ${ids.eventB}, ${ids.member}, ${ids.swapped}, 'purchased', 'webhook', ${second}, now())`;

    /** The processor's revoke, then its credit upsert into the new event, with a pause between. */
    const replay = (transactionRef: string, eventId: string) =>
      dbAdmin.transaction(async (tx) => {
        await revokeRescopedAddOnCredits(tx, {
          orgId: ids.org,
          transactionRef,
          payerId: ids.member,
          scope: { eventId },
        });
        // Without the member lock both replays delete their old row here, then each upsert waits
        // on the row the other deleted.
        await tx.execute(sql`select pg_sleep(0.2)`);
        await tx.execute(sql`
          INSERT INTO public.member_add_ons
            (org_id, event_id, member_id, add_on_id, status, source, external_transaction_ref, purchased_at)
          VALUES (${ids.org}, ${eventId}, ${ids.member}, ${ids.swapped}, 'purchased', 'webhook', ${transactionRef}, now())
          ON CONFLICT (org_id, event_id, member_id, add_on_id) WHERE event_id IS NOT NULL
          DO UPDATE SET status = 'purchased', external_transaction_ref = excluded.external_transaction_ref
          WHERE member_add_ons.status <> 'refunded'`);
      });

    const results = await Promise.allSettled([replay(first, ids.eventB), replay(second, ids.eventA)]);

    expect(results.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
    const swapped = (await rows()).filter((row) => row.add_on_id === ids.swapped);
    expect(swapped.map((row) => [row.event_id, row.status]).sort()).toEqual(
      [
        [ids.eventA, "purchased"],
        [ids.eventB, "purchased"],
      ].sort(),
    );
  });
});
