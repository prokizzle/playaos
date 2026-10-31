// @vitest-environment node

import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import { backfillEventFinances } from "../../../../scripts/backfill-event-finances";
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_FINANCIAL_BACKFILL_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_FINANCIAL_BACKFILL_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const ids = {
  org: randomUUID(),
  user: randomUUID(),
  deletedUser: randomUUID(),
  secondaryUser: randomUUID(),
  burn: randomUUID(),
  regional: randomUUID(),
  burnParticipation: randomUUID(),
  regionalParticipation: randomUUID(),
  burnTier: randomUUID(),
  regionalTier: randomUUID(),
  collection: randomUUID(),
  feeAssignment: randomUUID(),
  regionalFeeAssignment: randomUUID(),
  discountCode: randomUUID(),
  discountApplied: randomUUID(),
  scholarship: randomUUID(),
  pricingWindow: randomUUID(),
  payment: randomUUID(),
  refund: randomUUID(),
  burnLine: randomUUID(),
  regionalLine: randomUUID(),
  donationLine: randomUUID(),
  ambiguousLine: randomUUID(),
  noProvenanceLine: randomUUID(),
  deletedLine: randomUUID(),
  deletedFeeAssignment: randomUUID(),
  duplicateFeeOne: randomUUID(),
  duplicateFeeTwo: randomUUID(),
  deletedDiscountApplied: randomUUID(),
  deletedBurnParticipation: randomUUID(),
  duplicateScholarshipOne: randomUUID(),
  duplicateScholarshipTwo: randomUUID(),
  duplicateDiscountOne: randomUUID(),
  duplicateDiscountTwo: randomUUID(),
  secondaryBurnParticipation: randomUUID(),
  secondaryRegionalParticipation: randomUUID(),
};
const year = 2038;

describe.skipIf(!client)("event finance backfill", () => {
  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.account_deletions WHERE supabase_user_id = ${ids.deletedUser}`;
      await tx`DELETE FROM public.event_migration_mappings WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.refund_events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.dues_payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.payments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.scholarships WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.discounts_applied WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.discount_code_events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.pricing_windows WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.fee_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.dues_collections WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.discount_codes WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.fee_tiers WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.user}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.deletedUser}`;
      await tx`DELETE FROM auth.users WHERE id = ${ids.secondaryUser}`;
    });
    await client.end();
  });

  it("reconciles same-year event obligations without splitting payment or refund roots", async () => {
    if (!client) throw new Error("DATABASE_URL must point at an isolated migration test database");
    await client.begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug)
        VALUES (${ids.org}, 'Finance Fixture', ${`finance-${ids.org}`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES (${ids.user}, ${`finance-${ids.user}@events.invalid`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES (${ids.deletedUser}, ${`finance-${ids.deletedUser}@events.invalid`})`;
      await tx`INSERT INTO auth.users (id, email) VALUES (${ids.secondaryUser}, ${`finance-${ids.secondaryUser}@events.invalid`})`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
        VALUES (${ids.user}, ${ids.org}, ${ids.user}, ${ids.user.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
        VALUES (${ids.deletedUser}, ${ids.org}, ${ids.deletedUser}, ${ids.deletedUser.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.profiles (id, org_id, supabase_user_id, referral_code, role, status)
        VALUES (${ids.secondaryUser}, ${ids.org}, ${ids.secondaryUser}, ${ids.secondaryUser.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status) VALUES
        (${ids.burn}, ${ids.org}, 'burning-man-2038', 'Burning Man 2038', 'draft'),
        (${ids.regional}, ${ids.org}, 'love-burn-2038', 'Love Burn 2038', 'draft')`;
      await tx`INSERT INTO public.event_participations (id, org_id, event_id, profile_id, status) VALUES
        (${ids.burnParticipation}, ${ids.org}, ${ids.burn}, ${ids.user}, 'confirmed'),
        (${ids.regionalParticipation}, ${ids.org}, ${ids.regional}, ${ids.user}, 'confirmed'),
        (${ids.deletedBurnParticipation}, ${ids.org}, ${ids.burn}, ${ids.deletedUser}, 'confirmed'),
        (${ids.secondaryBurnParticipation}, ${ids.org}, ${ids.burn}, ${ids.secondaryUser}, 'confirmed'),
        (${ids.secondaryRegionalParticipation}, ${ids.org}, ${ids.regional}, ${ids.secondaryUser}, 'confirmed')`;
      await tx`INSERT INTO public.event_migration_mappings (
        source_table, source_key, org_id, target_table, target_event_id, status, source_fingerprint
      ) VALUES ('camp_years', ${String(year)}, ${ids.org}, 'events', ${ids.burn}, 'mapped', 'fixture')`;
      await tx`INSERT INTO public.event_migration_mappings (
        source_table, source_key, org_id, target_table, target_event_id, status, source_fingerprint
      ) VALUES
        ('camp_years', ${String(year + 1)}, ${ids.org}, 'events', ${ids.regional}, 'mapped', 'fixture'),
        ('camp_years', ${String(year + 2)}, ${ids.org}, 'events', ${ids.regional}, 'mapped', 'fixture')`;
      await tx`INSERT INTO public.event_migration_mappings (
        source_table, source_key, org_id, target_table, status, blocking_reason, source_fingerprint
      ) VALUES ('legacy_participations', 'deleted-source-row', ${ids.org}, 'event_participations',
        'unresolved', 'source_requires_review', 'fixture')`;

      await tx`INSERT INTO public.fee_tiers (id, org_id, name, display_name, amount, year) VALUES
        (${ids.burnTier}, ${ids.org}, 'base_dues', 'Burn dues', 100, ${year})`;
      await tx`INSERT INTO public.fee_tiers (id, org_id, event_id, name, display_name, amount, year) VALUES
        (${ids.regionalTier}, ${ids.org}, ${ids.regional}, 'base_dues', 'Regional dues', 80, ${year})`;
      await tx`INSERT INTO public.dues_collections (id, org_id, title, camp_year, crowded_collection_id, status)
        VALUES (${ids.collection}, ${ids.org}, '2038 dues', ${year}, ${`collection-${ids.org}`}, 'active')`;
      await tx`INSERT INTO public.fee_assignments (id, org_id, user_id, year, fee_tier_id, fee_type) VALUES
        (${ids.feeAssignment}, ${ids.org}, ${ids.user}, ${year}, ${ids.burnTier}, 'base')`;
      await tx`INSERT INTO public.fee_assignments (id, org_id, event_id, user_id, year, fee_tier_id, fee_type) VALUES
        (${ids.regionalFeeAssignment}, ${ids.org}, ${ids.regional}, ${ids.user}, ${year}, ${ids.regionalTier}, 'base')`;
      await tx`INSERT INTO public.fee_assignments (id, org_id, user_id, year, fee_tier_id, fee_type) VALUES
        (${ids.deletedFeeAssignment}, ${ids.org}, ${ids.deletedUser}, ${year}, ${ids.burnTier}, 'base')`;
      await tx`INSERT INTO public.discount_codes (id, org_id, code, discount_type, discount_value, year)
        VALUES (${ids.discountCode}, ${ids.org}, ${`BURN-${ids.org}`}, 'fixed', 15, ${year})`;
      await tx`INSERT INTO public.discounts_applied (id, org_id, user_id, year, discount_code_id)
        VALUES (${ids.discountApplied}, ${ids.org}, ${ids.user}, ${year}, ${ids.discountCode})`;
      await tx`INSERT INTO public.discounts_applied (id, org_id, user_id, year, discount_code_id)
        VALUES (${ids.deletedDiscountApplied}, ${ids.org}, ${ids.deletedUser}, ${year}, ${ids.discountCode})`;
      await tx`INSERT INTO public.scholarships (
        id, org_id, user_id, promo_code, discount_amount, year, discount_code_id
      ) VALUES (${ids.scholarship}, ${ids.org}, ${ids.user}, ${`BURN-${ids.org}`}, 15, ${year}, ${ids.discountCode})`;
      await tx`INSERT INTO public.scholarships (
        id, org_id, user_id, promo_code, discount_amount, year, discount_code_id
      ) VALUES
        (${ids.duplicateScholarshipOne}, ${ids.org}, ${ids.secondaryUser},
          ${`REGION-ONE-${ids.org}`}, 10, ${year + 1}, ${ids.discountCode}),
        (${ids.duplicateScholarshipTwo}, ${ids.org}, ${ids.secondaryUser},
          ${`REGION-TWO-${ids.org}`}, 10, ${year + 2}, ${ids.discountCode})`;
      await tx`INSERT INTO public.pricing_windows (
        id, org_id, fee_tier_id, name, starts_at, ends_at, base_amount, year
      ) VALUES (${ids.pricingWindow}, ${ids.org}, ${ids.burnTier}, 'Early dues',
        '2037-01-01T00:00:00Z', '2037-06-01T00:00:00Z', 90, ${year})`;

      await tx`INSERT INTO public.payments (
        id, org_id, givebutter_transaction_id, amount, payment_method, payment_status
      ) VALUES (${ids.payment}, ${ids.org}, ${`gb-transaction-shared-${ids.org}`}, 220, 'card', 'succeeded')`;
      await tx`INSERT INTO public.refund_events (
        id, org_id, givebutter_refund_id, givebutter_transaction_id, amount, refunded_at, payment_id, raw_payload
      ) VALUES (${ids.refund}, ${ids.org}, ${`gb-refund-shared-${ids.org}`}, ${`gb-transaction-shared-${ids.org}`},
        20, '2038-08-01T00:00:00Z', ${ids.payment}, '{"refund":"verified"}')`;
      await tx`INSERT INTO public.dues_payments (
        id, org_id, payment_id, user_id, description, price, discount, total, category, year, fee_tier_id
      ) VALUES (${ids.burnLine}, ${ids.org}, ${ids.payment}, ${ids.user}, 'Burning Man dues',
        100, 0, 100, 'base_dues', ${year}, ${ids.burnTier})`;
      await tx`INSERT INTO public.dues_payments (
        id, org_id, payment_id, user_id, description, price, discount, total, category, year, fee_tier_id
      ) VALUES (${ids.regionalLine}, ${ids.org}, ${ids.payment}, ${ids.user}, 'Love Burn dues',
        80, 0, 80, 'base_dues', ${year}, ${ids.regionalTier})`;
      await tx`INSERT INTO public.dues_payments (
        id, org_id, payment_id, user_id, description, price, discount, total, category, year
      ) VALUES (${ids.donationLine}, ${ids.org}, ${ids.payment}, ${ids.user}, 'General camp donation',
        25, 0, 25, 'donation', ${year})`;
      await tx`INSERT INTO public.dues_payments (
        id, org_id, payment_id, user_id, description, price, discount, total, category, year
      ) VALUES (${ids.ambiguousLine}, ${ids.org}, ${ids.payment}, ${ids.user}, 'Unmapped event dues',
        15, 0, 15, 'base_dues', ${year + 1})`;
      await tx`INSERT INTO public.dues_payments (
        id, org_id, payment_id, user_id, description, price, discount, total, category, year
      ) VALUES (${ids.noProvenanceLine}, ${ids.org}, ${ids.payment}, ${ids.user}, 'Unallocated dues line',
        12, 0, 12, 'base_dues', ${year})`;
      await tx`INSERT INTO public.dues_payments (
        id, org_id, payment_id, user_id, description, price, discount, total, category, year, fee_tier_id
      ) VALUES (${ids.deletedLine}, ${ids.org}, ${ids.payment}, ${ids.deletedUser}, 'Deleted member dues',
        30, 0, 30, 'base_dues', ${year}, ${ids.burnTier})`;
    });

    const dryRun = await backfillEventFinances(client, false, ids.org);
    expect(dryRun.cutover).toEqual({ ready: false, unresolvedMappings: 7 });
    expect([...dryRun.eventTotals].sort((left, right) => left.total.localeCompare(right.total))).toEqual([
      { org_id: ids.org, event_id: ids.burn, line_count: 2, total: "130.00" },
      { org_id: ids.org, event_id: ids.regional, line_count: 1, total: "80.00" },
    ]);
    expect(await client`SELECT event_id FROM public.dues_payments WHERE id = ${ids.burnLine}`).toEqual([
      { event_id: null },
    ]);
    expect(
      await client`SELECT count(*)::int AS count FROM public.discount_code_events WHERE org_id = ${ids.org}`,
    ).toEqual([{ count: 0 }]);

    const beforeDeletion = await backfillEventFinances(client, true, ids.org);
    expect(beforeDeletion.mappings.fee_assignments).toEqual({ mapped: 3, unresolved: 0, excluded: 0 });
    expect(beforeDeletion.mappings.discounts_applied).toEqual({ mapped: 2, unresolved: 0, excluded: 0 });
    await client`INSERT INTO public.account_deletions (supabase_user_id, profile_ids, status, completed_at)
      VALUES (${ids.deletedUser}, ARRAY[${ids.deletedUser}]::uuid[], 'completed', now())`;
    await client`INSERT INTO public.fee_assignments (id, org_id, user_id, year, fee_tier_id, fee_type) VALUES
      (${ids.duplicateFeeOne}, ${ids.org}, ${ids.secondaryUser}, ${year + 1}, ${ids.burnTier}, 'base'),
      (${ids.duplicateFeeTwo}, ${ids.org}, ${ids.secondaryUser}, ${year + 2}, ${ids.burnTier}, 'base')`;
    await client`INSERT INTO public.discounts_applied (id, org_id, user_id, year, discount_code_id)
      VALUES
        (${ids.duplicateDiscountOne}, ${ids.org}, ${ids.secondaryUser}, ${year + 1}, ${ids.discountCode}),
        (${ids.duplicateDiscountTwo}, ${ids.org}, ${ids.secondaryUser}, ${year + 2}, ${ids.discountCode})`;
    await client`INSERT INTO public.discount_code_events (org_id, discount_code_id, event_id)
      VALUES (${ids.org}, ${ids.discountCode}, ${ids.regional})`;
    const applied = await backfillEventFinances(client, true, ids.org);
    const repeated = await backfillEventFinances(client, true, ids.org);
    expect(applied).toEqual(repeated);
    expect(applied.mappings).toEqual({
      fee_tiers: { mapped: 2, unresolved: 0, excluded: 0 },
      dues_collections: { mapped: 1, unresolved: 0, excluded: 0 },
      discount_code_events: { mapped: 3, unresolved: 4, excluded: 1 },
      fee_assignments: { mapped: 2, unresolved: 2, excluded: 1 },
      discounts_applied: { mapped: 1, unresolved: 2, excluded: 1 },
      scholarships: { mapped: 1, unresolved: 2, excluded: 0 },
      pricing_windows: { mapped: 1, unresolved: 0, excluded: 0 },
      dues_payments: { mapped: 2, unresolved: 2, excluded: 2 },
    });
    expect(
      await client`SELECT source_key, status, blocking_reason FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_table = 'scholarships'
          AND source_key IN (${ids.duplicateScholarshipOne}, ${ids.duplicateScholarshipTwo})
        ORDER BY source_key`,
    ).toEqual(
      [
        {
          source_key: ids.duplicateScholarshipOne,
          status: "unresolved",
          blocking_reason: "event_obligation_unique_conflict",
        },
        {
          source_key: ids.duplicateScholarshipTwo,
          status: "unresolved",
          blocking_reason: "event_obligation_unique_conflict",
        },
      ].sort((left, right) => left.source_key.localeCompare(right.source_key)),
    );
    expect(
      await client`SELECT source_key, status, blocking_reason FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_table = 'fee_assignments'
          AND source_key IN (${ids.duplicateFeeOne}, ${ids.duplicateFeeTwo}) ORDER BY source_key`,
    ).toEqual(
      [ids.duplicateFeeOne, ids.duplicateFeeTwo].sort().map((source_key) => ({
        source_key,
        status: "unresolved",
        blocking_reason: "event_obligation_unique_conflict",
      })),
    );
    expect(applied.cutover).toEqual({ ready: false, unresolvedMappings: 13 });
    const lineEvents =
      await client`SELECT id, event_id FROM public.dues_payments WHERE org_id = ${ids.org} ORDER BY id`;
    expect(lineEvents).toEqual(
      [
        { id: ids.ambiguousLine, event_id: null },
        { id: ids.burnLine, event_id: ids.burn },
        { id: ids.donationLine, event_id: null },
        { id: ids.deletedLine, event_id: ids.burn },
        { id: ids.noProvenanceLine, event_id: null },
        { id: ids.regionalLine, event_id: ids.regional },
      ].sort((left, right) => left.id.localeCompare(right.id)),
    );
    const tierEvents = await client`SELECT id, event_id FROM public.fee_tiers WHERE org_id = ${ids.org} ORDER BY id`;
    expect(tierEvents).toEqual(
      [
        { id: ids.burnTier, event_id: ids.burn },
        { id: ids.regionalTier, event_id: ids.regional },
      ].sort((left, right) => left.id.localeCompare(right.id)),
    );
    expect(await client`SELECT id, event_id FROM public.dues_collections WHERE id = ${ids.collection}`).toEqual([
      { id: ids.collection, event_id: ids.burn },
    ]);
    expect(await client`SELECT id, event_id FROM public.fee_assignments WHERE org_id = ${ids.org} ORDER BY id`).toEqual(
      [
        { id: ids.feeAssignment, event_id: ids.burn },
        { id: ids.deletedFeeAssignment, event_id: ids.burn },
        { id: ids.duplicateFeeOne, event_id: null },
        { id: ids.duplicateFeeTwo, event_id: null },
        { id: ids.regionalFeeAssignment, event_id: ids.regional },
      ].sort((left, right) => left.id.localeCompare(right.id)),
    );
    expect(
      await client`SELECT status, target_event_id, blocking_reason FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_table = 'fee_assignments' AND source_key = ${ids.deletedFeeAssignment}`,
    ).toEqual([{ status: "excluded", target_event_id: null, blocking_reason: "financial_profile_account_deleted" }]);
    expect(
      await client`SELECT status, target_event_id, blocking_reason FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_table = 'discounts_applied' AND source_key = ${ids.deletedDiscountApplied}`,
    ).toEqual([{ status: "excluded", target_event_id: null, blocking_reason: "financial_profile_account_deleted" }]);
    expect(await client`SELECT id, event_id FROM public.discounts_applied WHERE id = ${ids.discountApplied}`).toEqual([
      { id: ids.discountApplied, event_id: ids.burn },
    ]);
    expect(await client`SELECT id, event_id FROM public.scholarships WHERE id = ${ids.scholarship}`).toEqual([
      { id: ids.scholarship, event_id: ids.burn },
    ]);
    expect(await client`SELECT id, event_id FROM public.pricing_windows WHERE id = ${ids.pricingWindow}`).toEqual([
      { id: ids.pricingWindow, event_id: ids.burn },
    ]);
    expect(
      await client`SELECT org_id, event_id, discount_code_id FROM public.discount_code_events
      WHERE org_id = ${ids.org} ORDER BY event_id`,
    ).toEqual(
      [
        { org_id: ids.org, event_id: ids.burn, discount_code_id: ids.discountCode },
        { org_id: ids.org, event_id: ids.regional, discount_code_id: ids.discountCode },
      ].sort((left, right) => left.event_id.localeCompare(right.event_id)),
    );
    expect(
      await client`SELECT id, givebutter_transaction_id, amount FROM public.payments WHERE id = ${ids.payment}`,
    ).toEqual([{ id: ids.payment, givebutter_transaction_id: `gb-transaction-shared-${ids.org}`, amount: "220.00" }]);
    expect(
      await client`SELECT id, givebutter_refund_id, payment_id FROM public.refund_events WHERE id = ${ids.refund}`,
    ).toEqual([{ id: ids.refund, givebutter_refund_id: `gb-refund-shared-${ids.org}`, payment_id: ids.payment }]);
    expect(
      await client`SELECT count(*)::int AS count FROM public.discount_code_events WHERE org_id = ${ids.org}`,
    ).toEqual([{ count: 2 }]);

    expect(
      await client`SELECT source_key, status, blocking_reason FROM public.event_migration_mappings
        WHERE org_id = ${ids.org} AND source_table = 'discount_code_events'
          AND source_key IN (${`scholarships:${ids.duplicateScholarshipOne}`}, ${`scholarships:${ids.duplicateScholarshipTwo}`})
        ORDER BY source_key`,
    ).toEqual(
      [
        {
          source_key: `scholarships:${ids.duplicateScholarshipOne}`,
          status: "unresolved",
          blocking_reason: "discount_code_event_obligation_unique_conflict",
        },
        {
          source_key: `scholarships:${ids.duplicateScholarshipTwo}`,
          status: "unresolved",
          blocking_reason: "discount_code_event_obligation_unique_conflict",
        },
      ].sort((left, right) => left.source_key.localeCompare(right.source_key)),
    );
    await client`UPDATE public.scholarships SET year = ${year} WHERE id = ${ids.duplicateScholarshipOne}`;
    await client`UPDATE public.discounts_applied SET year = ${year} WHERE id = ${ids.duplicateDiscountOne}`;
    await client`UPDATE public.fee_assignments SET fee_tier_id = ${ids.regionalTier} WHERE id = ${ids.duplicateFeeOne}`;
    const corrected = await backfillEventFinances(client, true, ids.org);
    expect(corrected.mappings.scholarships).toEqual({ mapped: 3, unresolved: 0, excluded: 0 });
    expect(corrected.mappings.discounts_applied).toEqual({ mapped: 3, unresolved: 0, excluded: 1 });
    expect(corrected.mappings.fee_assignments).toEqual({ mapped: 4, unresolved: 0, excluded: 1 });
    expect(
      await client`SELECT id, event_id FROM public.scholarships WHERE id IN (${ids.duplicateScholarshipOne}, ${ids.duplicateScholarshipTwo}) ORDER BY id`,
    ).toEqual(
      [
        { id: ids.duplicateScholarshipOne, event_id: ids.burn },
        { id: ids.duplicateScholarshipTwo, event_id: ids.regional },
      ].sort((left, right) => left.id.localeCompare(right.id)),
    );
    expect(
      await client`SELECT id, event_id FROM public.discounts_applied
        WHERE id IN (${ids.duplicateDiscountOne}, ${ids.duplicateDiscountTwo}) ORDER BY id`,
    ).toEqual(
      [
        { id: ids.duplicateDiscountOne, event_id: ids.burn },
        { id: ids.duplicateDiscountTwo, event_id: ids.regional },
      ].sort((left, right) => left.id.localeCompare(right.id)),
    );
  });
});
