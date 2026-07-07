/**
 * Integration test: cross-org reads via the RLS-aware Drizzle client are
 * blocked by Postgres policies (PLA-326).
 *
 * Seeds two orgs with one profile each. Authenticates as profile A and
 * tries to read profile B by ID — expects `undefined` because the RLS
 * policy on `profiles` filters by `org_id = auth.jwt()->>'org_id'` and
 * `supabase_user_id = auth.jwt()->>'sub'`. The same-org read should succeed.
 *
 * Skips when DATABASE_URL_RLS is absent so the CI unit-test job is
 * unaffected. Requires:
 *   - DATABASE_URL → privileged role (for seeding + teardown)
 *   - DATABASE_URL_RLS → restricted `rls_client` role (the SUT)
 *
 * Run locally with `supabase start && supabase db reset --local`, then
 * `pnpm --filter @playa-os/db exec vitest run src/__tests__/rls.integration.test.ts`.
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { getApplicationByIdRls } from "../queries/applications";
import { getPaymentByIdRls, listDuesPaymentsRls, listPaymentsRls } from "../queries/payments";
import { getProfileByIdRls } from "../queries/profiles";
import { randomUUID } from "node:crypto";

const hasRls = !!process.env.DATABASE_URL_RLS;

// Stable-ish identifiers so a failed teardown is easy to clean up.
const SUFFIX = "pla326_rls_pilot";

describe.skipIf(!hasRls)("RLS — cross-org reads (integration)", () => {
  let orgAId: string;
  let orgBId: string;
  let profileAId: string;
  let profileBId: string;
  let applicationAId: string;
  let applicationBId: string;
  let paymentAId: string;
  let paymentBId: string;
  let duesPaymentAId: string;
  let duesPaymentBId: string;
  const supabaseUserA = "11111111-1111-4111-8111-111111111111";
  const supabaseUserB = "22222222-2222-4222-8222-222222222222";

  beforeAll(async () => {
    // Seed two orgs. ON CONFLICT targets slug so renamed clerk_org_id values
    // can recover from rows left behind by older local test runs.
    const orgARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (clerk_org_id, name, slug)
      VALUES (
        ${`legacy_org_a_${SUFFIX}`},
        'RLS Test — Org A (PLA-326)',
        ${`rls-test-org-a-${SUFFIX}`}
      )
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, clerk_org_id = EXCLUDED.clerk_org_id
      RETURNING id
    `);
    orgAId = orgARows[0].id;

    const orgBRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (clerk_org_id, name, slug)
      VALUES (
        ${`legacy_org_b_${SUFFIX}`},
        'RLS Test — Org B (PLA-326)',
        ${`rls-test-org-b-${SUFFIX}`}
      )
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, clerk_org_id = EXCLUDED.clerk_org_id
      RETURNING id
    `);
    orgBId = orgBRows[0].id;

    // Profile A in Org A, Profile B in Org B. `ON CONFLICT` keeps the
    // existing row id stable across reruns where teardown was skipped, so
    // we MUST capture the returned id rather than trusting the locally
    // generated UUID — otherwise same-org reads + teardown deletes target
    // a row that doesn't exist.
    const requestedProfileAId = randomUUID();
    const requestedProfileBId = randomUUID();

    const profileARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO profiles (id, email, referral_code, org_id, supabase_user_id, first_name, last_name)
      VALUES (
        ${requestedProfileAId},
        ${`a+${SUFFIX}@example.com`},
        ${`A${SUFFIX.slice(0, 10)}`},
        ${orgAId},
        ${supabaseUserA},
        'Alice',
        'A'
      )
      ON CONFLICT (supabase_user_id, org_id) DO UPDATE SET first_name = EXCLUDED.first_name
      RETURNING id
    `);
    profileAId = profileARows[0].id;

    const profileBRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO profiles (id, email, referral_code, org_id, supabase_user_id, first_name, last_name)
      VALUES (
        ${requestedProfileBId},
        ${`b+${SUFFIX}@example.com`},
        ${`B${SUFFIX.slice(0, 10)}`},
        ${orgBId},
        ${supabaseUserB},
        'Bob',
        'B'
      )
      ON CONFLICT (supabase_user_id, org_id) DO UPDATE SET first_name = EXCLUDED.first_name
      RETURNING id
    `);
    profileBId = profileBRows[0].id;

    // One application per org. `applications` has a unique constraint on
    // (year, user_id) — `ON CONFLICT (year, user_id)` keeps the existing
    // row id across reruns where teardown was skipped. RETURNING id is
    // captured so we use the actual persisted id (matching the pattern
    // used for `profiles` above).
    const applicationARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO applications (id, user_id, org_id, year)
      VALUES (${randomUUID()}, ${profileAId}, ${orgAId}, 2099)
      ON CONFLICT (year, user_id) DO UPDATE SET org_id = EXCLUDED.org_id
      RETURNING id
    `);
    applicationAId = applicationARows[0].id;

    const applicationBRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO applications (id, user_id, org_id, year)
      VALUES (${randomUUID()}, ${profileBId}, ${orgBId}, 2099)
      ON CONFLICT (year, user_id) DO UPDATE SET org_id = EXCLUDED.org_id
      RETURNING id
    `);
    applicationBId = applicationBRows[0].id;

    // One payment per org. `payments` has no convenient natural-key unique
    // constraint, so we use a synthetic uuid-on-id approach. Pre-clear any
    // payments left behind by prior runs whose teardown was skipped — new
    // uuids wouldn't collide with old rows, so without this, `listPayments`
    // assertions would see stale rows alongside the freshly seeded ones.
    await dbAdmin.execute(sql`
      DELETE FROM payments
      WHERE (user_id = ${profileAId} AND org_id = ${orgAId})
         OR (user_id = ${profileBId} AND org_id = ${orgBId})
    `);

    paymentAId = randomUUID();
    paymentBId = randomUUID();

    await dbAdmin.execute(sql`
      INSERT INTO payments (id, user_id, org_id, amount)
      VALUES (${paymentAId}, ${profileAId}, ${orgAId}, 100)
      ON CONFLICT (id) DO NOTHING
    `);
    await dbAdmin.execute(sql`
      INSERT INTO payments (id, user_id, org_id, amount)
      VALUES (${paymentBId}, ${profileBId}, ${orgBId}, 200)
      ON CONFLICT (id) DO NOTHING
    `);

    // One dues_payment per org, each pointing at its org's payment row.
    // Pre-delete by (user_id, org_id) for the same flakiness-avoidance
    // reason as `payments` above.
    await dbAdmin.execute(sql`
      DELETE FROM dues_payments
      WHERE (user_id = ${profileAId} AND org_id = ${orgAId})
         OR (user_id = ${profileBId} AND org_id = ${orgBId})
    `);

    duesPaymentAId = randomUUID();
    duesPaymentBId = randomUUID();

    await dbAdmin.execute(sql`
      INSERT INTO dues_payments (id, payment_id, user_id, org_id, year, description, price, total)
      VALUES (${duesPaymentAId}, ${paymentAId}, ${profileAId}, ${orgAId}, 2099, 'dues A', 100, 100)
      ON CONFLICT (id) DO NOTHING
    `);
    await dbAdmin.execute(sql`
      INSERT INTO dues_payments (id, payment_id, user_id, org_id, year, description, price, total)
      VALUES (${duesPaymentBId}, ${paymentBId}, ${profileBId}, ${orgBId}, 2099, 'dues B', 200, 200)
      ON CONFLICT (id) DO NOTHING
    `);
  });

  afterAll(async () => {
    // dues_payments → payments → applications → profiles → organizations
    if (duesPaymentAId) await dbAdmin.execute(sql`DELETE FROM dues_payments WHERE id = ${duesPaymentAId}`);
    if (duesPaymentBId) await dbAdmin.execute(sql`DELETE FROM dues_payments WHERE id = ${duesPaymentBId}`);
    if (paymentAId) await dbAdmin.execute(sql`DELETE FROM payments WHERE id = ${paymentAId}`);
    if (paymentBId) await dbAdmin.execute(sql`DELETE FROM payments WHERE id = ${paymentBId}`);
    if (applicationAId) await dbAdmin.execute(sql`DELETE FROM applications WHERE id = ${applicationAId}`);
    if (applicationBId) await dbAdmin.execute(sql`DELETE FROM applications WHERE id = ${applicationBId}`);
    if (profileAId) await dbAdmin.execute(sql`DELETE FROM profiles WHERE id = ${profileAId}`);
    if (profileBId) await dbAdmin.execute(sql`DELETE FROM profiles WHERE id = ${profileBId}`);
    if (orgAId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgAId}`);
    if (orgBId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgBId}`);
  });

  it("same-org read returns the row", async () => {
    const result = await getProfileByIdRls(profileAId, {
      supabaseUserId: supabaseUserA,
      orgId: orgAId,
    });
    expect(result?.id).toBe(profileAId);
  });

  it("cross-org read is blocked by RLS (returns undefined)", async () => {
    const result = await getProfileByIdRls(profileBId, {
      supabaseUserId: supabaseUserA,
      orgId: orgAId,
    });
    expect(result).toBeUndefined();
  });

  // ---------------------------------------------------------------------------
  // applications (PLA-475 sub-PR 1)
  // ---------------------------------------------------------------------------

  it("same-org application read returns the row + eager-loaded profile", async () => {
    const result = await getApplicationByIdRls(applicationAId, {
      supabaseUserId: supabaseUserA,
      orgId: orgAId,
    });
    expect(result?.id).toBe(applicationAId);
    // Pin the with: { profile_userId } contract — if someone drops it,
    // this fails instead of silently returning undefined for the relation.
    expect(result?.profile_userId?.id).toBe(profileAId);
  });

  it("cross-org application read is blocked by RLS (returns undefined)", async () => {
    const result = await getApplicationByIdRls(applicationBId, {
      supabaseUserId: supabaseUserA,
      orgId: orgAId,
    });
    expect(result).toBeUndefined();
  });

  // ---------------------------------------------------------------------------
  // payments (PLA-475 sub-PR 2)
  // ---------------------------------------------------------------------------

  it("same-org payment read returns the row", async () => {
    const result = await getPaymentByIdRls(paymentAId, {
      supabaseUserId: supabaseUserA,
      orgId: orgAId,
    });
    expect(result?.id).toBe(paymentAId);
  });

  it("cross-org payment read is blocked by RLS (returns undefined)", async () => {
    const result = await getPaymentByIdRls(paymentBId, {
      supabaseUserId: supabaseUserA,
      orgId: orgAId,
    });
    expect(result).toBeUndefined();
  });

  it("listPaymentsRls returns only same-org rows", async () => {
    const result = await listPaymentsRls({ supabaseUserId: supabaseUserA, orgId: orgAId }, { userId: profileAId });
    expect(result.map((r) => r.id)).toEqual([paymentAId]);
  });

  it("listPaymentsRls under one org cannot see another org's payments via filter", async () => {
    // Even when filtering by the other org's profile id explicitly, RLS
    // blocks the row at the source.
    const result = await listPaymentsRls({ supabaseUserId: supabaseUserA, orgId: orgAId }, { userId: profileBId });
    expect(result).toEqual([]);
  });

  // ---------------------------------------------------------------------------
  // dues_payments (PLA-475 sub-PR 3)
  // ---------------------------------------------------------------------------

  it("listDuesPaymentsRls returns only same-org rows with the eager-loaded payment", async () => {
    const result = await listDuesPaymentsRls({ supabaseUserId: supabaseUserA, orgId: orgAId }, { userId: profileAId });
    expect(result.map((r) => r.id)).toEqual([duesPaymentAId]);
    // Pin the with: { payment } contract — if someone drops the relation,
    // this fails instead of silently returning undefined.
    expect(result[0]?.payment?.id).toBe(paymentAId);
  });

  it("listDuesPaymentsRls under one org cannot see another org's dues via filter", async () => {
    const result = await listDuesPaymentsRls({ supabaseUserId: supabaseUserA, orgId: orgAId }, { userId: profileBId });
    expect(result).toEqual([]);
  });
});
