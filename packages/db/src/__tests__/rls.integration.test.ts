/**
 * Integration test: cross-org reads via the RLS-aware Drizzle client are
 * blocked by Postgres policies (PLA-326).
 *
 * Seeds two orgs with one profile each. Authenticates as profile A and
 * tries to read profile B by ID — expects `undefined` because the RLS
 * policy on `profiles` filters by `org_id = (auth.jwt() -> 'publicMetadata'
 * ->> 'orgId')::uuid`. The same-org read should succeed.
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

import { db } from "../client";
import { getApplicationByIdRls } from "../queries/applications";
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
  const clerkUserA = `clerk_user_a_${SUFFIX}`;
  const clerkUserB = `clerk_user_b_${SUFFIX}`;

  beforeAll(async () => {
    // Seed two orgs. ON CONFLICT covers re-runs of a failed teardown.
    const orgARows = await db.execute<{ id: string }>(sql`
      INSERT INTO organizations (clerk_org_id, name, slug)
      VALUES (
        ${`clerk_org_a_${SUFFIX}`},
        'RLS Test — Org A (PLA-326)',
        ${`rls-test-org-a-${SUFFIX}`}
      )
      ON CONFLICT (clerk_org_id) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    orgAId = orgARows[0].id;

    const orgBRows = await db.execute<{ id: string }>(sql`
      INSERT INTO organizations (clerk_org_id, name, slug)
      VALUES (
        ${`clerk_org_b_${SUFFIX}`},
        'RLS Test — Org B (PLA-326)',
        ${`rls-test-org-b-${SUFFIX}`}
      )
      ON CONFLICT (clerk_org_id) DO UPDATE SET name = EXCLUDED.name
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

    const profileARows = await db.execute<{ id: string }>(sql`
      INSERT INTO profiles (id, email, referral_code, org_id, clerk_user_id, first_name, last_name)
      VALUES (
        ${requestedProfileAId},
        ${`a+${SUFFIX}@example.com`},
        ${`A${SUFFIX.slice(0, 10)}`},
        ${orgAId},
        ${clerkUserA},
        'Alice',
        'A'
      )
      ON CONFLICT (clerk_user_id, org_id) DO UPDATE SET first_name = EXCLUDED.first_name
      RETURNING id
    `);
    profileAId = profileARows[0].id;

    const profileBRows = await db.execute<{ id: string }>(sql`
      INSERT INTO profiles (id, email, referral_code, org_id, clerk_user_id, first_name, last_name)
      VALUES (
        ${requestedProfileBId},
        ${`b+${SUFFIX}@example.com`},
        ${`B${SUFFIX.slice(0, 10)}`},
        ${orgBId},
        ${clerkUserB},
        'Bob',
        'B'
      )
      ON CONFLICT (clerk_user_id, org_id) DO UPDATE SET first_name = EXCLUDED.first_name
      RETURNING id
    `);
    profileBId = profileBRows[0].id;

    // One application per org. `applications` has a unique constraint on
    // (year, user_id) — `ON CONFLICT (year, user_id)` keeps the existing
    // row id across reruns where teardown was skipped. RETURNING id is
    // captured so we use the actual persisted id (matching the pattern
    // used for `profiles` above).
    const applicationARows = await db.execute<{ id: string }>(sql`
      INSERT INTO applications (id, user_id, org_id, year)
      VALUES (${randomUUID()}, ${profileAId}, ${orgAId}, 2099)
      ON CONFLICT (year, user_id) DO UPDATE SET org_id = EXCLUDED.org_id
      RETURNING id
    `);
    applicationAId = applicationARows[0].id;

    const applicationBRows = await db.execute<{ id: string }>(sql`
      INSERT INTO applications (id, user_id, org_id, year)
      VALUES (${randomUUID()}, ${profileBId}, ${orgBId}, 2099)
      ON CONFLICT (year, user_id) DO UPDATE SET org_id = EXCLUDED.org_id
      RETURNING id
    `);
    applicationBId = applicationBRows[0].id;
  });

  afterAll(async () => {
    if (applicationAId) await db.execute(sql`DELETE FROM applications WHERE id = ${applicationAId}`);
    if (applicationBId) await db.execute(sql`DELETE FROM applications WHERE id = ${applicationBId}`);
    if (profileAId) await db.execute(sql`DELETE FROM profiles WHERE id = ${profileAId}`);
    if (profileBId) await db.execute(sql`DELETE FROM profiles WHERE id = ${profileBId}`);
    if (orgAId) await db.execute(sql`DELETE FROM organizations WHERE id = ${orgAId}`);
    if (orgBId) await db.execute(sql`DELETE FROM organizations WHERE id = ${orgBId}`);
  });

  it("same-org read returns the row", async () => {
    const result = await getProfileByIdRls(profileAId, {
      clerkUserId: clerkUserA,
      orgId: orgAId,
    });
    expect(result?.id).toBe(profileAId);
  });

  it("cross-org read is blocked by RLS (returns undefined)", async () => {
    const result = await getProfileByIdRls(profileBId, {
      clerkUserId: clerkUserA,
      orgId: orgAId,
    });
    expect(result).toBeUndefined();
  });

  // ---------------------------------------------------------------------------
  // applications (PLA-475 sub-PR 1)
  // ---------------------------------------------------------------------------

  it("same-org application read returns the row + eager-loaded profile", async () => {
    const result = await getApplicationByIdRls(applicationAId, {
      clerkUserId: clerkUserA,
      orgId: orgAId,
    });
    expect(result?.id).toBe(applicationAId);
    // Pin the with: { profile_userId } contract — if someone drops it,
    // this fails instead of silently returning undefined for the relation.
    expect(result?.profile_userId?.id).toBe(profileAId);
  });

  it("cross-org application read is blocked by RLS (returns undefined)", async () => {
    const result = await getApplicationByIdRls(applicationBId, {
      clerkUserId: clerkUserA,
      orgId: orgAId,
    });
    expect(result).toBeUndefined();
  });
});
