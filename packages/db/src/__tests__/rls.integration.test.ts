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
 * `pnpm test:rls` provisions both against a local Supabase stack, and the .husky/pre-push hook
 * runs it when a push touches supabase/migrations/ or packages/db/ (PLA-982). These are
 * deliberately NOT in CI — the runtime suites need Docker, which the self-hosted runners lack.
 * This previously never ran anywhere, and had
 * rotted: the ON CONFLICT below could not infer a partial index, `auth.users` rows were
 * never seeded for the FK, and the profiles were left at the default 'applicant'/'registered'
 * which `applications_select_admin` (PLA-977b) correctly denies.
 *
 * NOTE ON COVERAGE: every assertion here authenticates via `buildRlsToken`, which always
 * sets `org_id`. That is the token shape a server-side request has — not what a browser
 * session carries. Policies keyed on `current_org_id()` therefore look healthy here even
 * when they are deny-all in production. `rls-realtime-session.integration.test.ts` covers
 * that gap with `buildSessionRlsToken`; keep new bare-session cases there.
 *
 * Run locally with `supabase start && supabase db reset --local`, then
 * `pnpm --filter @playa-os/db exec vitest run src/__tests__/rls.integration.test.ts`.
 */

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin, dbRls } from "../client";
import { getApplicationByIdRls } from "../queries/applications";
import { getPaymentByIdRls, listPaymentsRls } from "../queries/payments";
import { getProfileByIdRls } from "../queries/profiles";
import { buildRlsToken } from "../rls";
import { duesPayments } from "../schema/payments";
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
    // Seed two orgs. ON CONFLICT targets the unique slug so a row left behind by
    // an older local test run is recovered rather than duplicated.
    const orgARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES (
        'RLS Test — Org A (PLA-326)',
        ${`rls-test-org-a-${SUFFIX}`}
      )
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    orgAId = orgARows[0].id;

    const orgBRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES (
        'RLS Test — Org B (PLA-326)',
        ${`rls-test-org-b-${SUFFIX}`}
      )
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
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

    // profiles.supabase_user_id is FK-constrained to auth.users.id, so the auth rows must
    // exist first. Only `id` is required on auth.users.
    for (const [userId, label] of [
      [supabaseUserA, "a"],
      [supabaseUserB, "b"],
    ] as const) {
      await dbAdmin.execute(sql`
        INSERT INTO auth.users (id, email)
        VALUES (${userId}, ${`${label}+auth+${SUFFIX}@example.com`})
        ON CONFLICT (id) DO NOTHING
      `);
    }

    const profileARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO profiles (id, email, referral_code, org_id, supabase_user_id, first_name, last_name, role, status)
      VALUES (
        ${requestedProfileAId},
        ${`a+${SUFFIX}@example.com`},
        ${`A${SUFFIX.slice(0, 10)}`},
        ${orgAId},
        ${supabaseUserA},
        'Alice',
        'A',
        -- applications_select_admin (PLA-977b) requires current_is_org_admin, which
        -- checks role AND status IN ('active','approved'). The column defaults are
        -- 'applicant'/'registered', so without these the admin-facing queries under
        -- test are correctly denied and the same-org assertions fail.
        'admin',
        'active'
      )
      -- profiles_supabase_user_id_org_id_key is a PARTIAL unique index
      -- (WHERE supabase_user_id IS NOT NULL). Postgres cannot infer a partial index for
      -- ON CONFLICT unless the statement repeats its predicate, so omitting this raises
      -- 42P10 "no unique or exclusion constraint matching the ON CONFLICT specification".
      -- role/status are in the update list, not just first_name: a profile left behind by a
      -- run whose teardown was skipped would otherwise be recovered with its old values, and
      -- a stale 'applicant'/'registered' pair is denied by the admin-only policies — exactly
      -- the failure the explicit role/status above exists to prevent.
      ON CONFLICT (supabase_user_id, org_id) WHERE supabase_user_id IS NOT NULL
        DO UPDATE SET
          first_name = EXCLUDED.first_name,
          role = EXCLUDED.role,
          status = EXCLUDED.status
      RETURNING id
    `);
    profileAId = profileARows[0].id;

    const profileBRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO profiles (id, email, referral_code, org_id, supabase_user_id, first_name, last_name, role, status)
      VALUES (
        ${requestedProfileBId},
        ${`b+${SUFFIX}@example.com`},
        ${`B${SUFFIX.slice(0, 10)}`},
        ${orgBId},
        ${supabaseUserB},
        'Bob',
        'B',
        -- applications_select_admin (PLA-977b) requires current_is_org_admin, which
        -- checks role AND status IN ('active','approved'). The column defaults are
        -- 'applicant'/'registered', so without these the admin-facing queries under
        -- test are correctly denied and the same-org assertions fail.
        'admin',
        'active'
      )
      -- profiles_supabase_user_id_org_id_key is a PARTIAL unique index
      -- (WHERE supabase_user_id IS NOT NULL). Postgres cannot infer a partial index for
      -- ON CONFLICT unless the statement repeats its predicate, so omitting this raises
      -- 42P10 "no unique or exclusion constraint matching the ON CONFLICT specification".
      -- role/status are in the update list, not just first_name: a profile left behind by a
      -- run whose teardown was skipped would otherwise be recovered with its old values, and
      -- a stale 'applicant'/'registered' pair is denied by the admin-only policies — exactly
      -- the failure the explicit role/status above exists to prevent.
      ON CONFLICT (supabase_user_id, org_id) WHERE supabase_user_id IS NOT NULL
        DO UPDATE SET
          first_name = EXCLUDED.first_name,
          role = EXCLUDED.role,
          status = EXCLUDED.status
      RETURNING id
    `);
    profileBId = profileBRows[0].id;

    // One application per org. `applications` has a unique constraint on
    // (year, user_id) for legacy rows where event_id is NULL — the conflict
    // target must repeat the partial-index predicate. RETURNING id is captured
    // so reruns preserve the persisted id when teardown was skipped.
    const applicationARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO applications (id, user_id, org_id, year)
      VALUES (${randomUUID()}, ${profileAId}, ${orgAId}, 2099)
      ON CONFLICT (year, user_id) WHERE event_id IS NULL DO UPDATE SET org_id = EXCLUDED.org_id
      RETURNING id
    `);
    applicationAId = applicationARows[0].id;

    const applicationBRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO applications (id, user_id, org_id, year)
      VALUES (${randomUUID()}, ${profileBId}, ${orgBId}, 2099)
      ON CONFLICT (year, user_id) WHERE event_id IS NULL DO UPDATE SET org_id = EXCLUDED.org_id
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
    // auth.users last — profiles reference it.
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id IN (${supabaseUserA}, ${supabaseUserB})`);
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
  // dues_payments (PLA-475 sub-PR 3). The listDuesPaymentsRls helper had no caller and was removed
  // (playa-0i3qp.11.5.11); the policy is still evaluated here through the same RLS-scoped query.
  // ---------------------------------------------------------------------------

  const duesPaymentsRls = (userId: string) =>
    dbRls.rls(buildRlsToken({ supabaseUserId: supabaseUserA, orgId: orgAId }), (tx) =>
      tx.query.duesPayments.findMany({
        where: eq(duesPayments.userId, userId),
        with: { payment: { columns: { id: true } } },
      }),
    );

  it("dues_payments RLS returns only same-org rows with the eager-loaded payment", async () => {
    const result = await duesPaymentsRls(profileAId);
    expect(result.map((r) => r.id)).toEqual([duesPaymentAId]);
    // Pin the with: { payment } contract — if someone drops the relation,
    // this fails instead of silently returning undefined.
    expect(result[0]?.payment?.id).toBe(paymentAId);
  });

  it("dues_payments RLS under one org cannot see another org's dues via filter", async () => {
    expect(await duesPaymentsRls(profileBId)).toEqual([]);
  });
});
