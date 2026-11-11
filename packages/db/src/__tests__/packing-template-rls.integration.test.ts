/**
 * Integration test: RLS policies on the three-layer packing list tables work at runtime.
 *
 * WHY THIS IS NOT A STATIC AUDIT: The SQL for `FOR ALL TO authenticated USING (...) WITH CHECK (...)`
 * looks correct when read. Only runtime evaluation with actual Supabase JWT claims proves the policies
 * work — a policy keyed on a missing JWT claim would evaluate as deny-all, and static text reading
 * cannot tell the difference (ADR-061, PLA-977/978).
 *
 * Three tables are tested:
 *   1. packing_template_hides_org — org-scoped hides, tests org isolation via current_org_id()
 *   2. packing_template_hides_user — user-scoped hides, tests user isolation via current_supabase_user_id()
 *   3. packing_item_status — unified status store, tests both SELECT and UPDATE isolation under a single FOR ALL policy
 *
 * Each table is seeded with two rows belonging to different owners (different orgs or different users).
 * Authenticated queries are run via dbRls.rls with explicit JWT claims, and both same-owner and
 * cross-owner operations are verified. The critical assertion is that cross-owner writes are blocked by
 * the WITH CHECK clause, not just SELECTs — this proves the policy actually enforces, not just reads.
 *
 * Run via `pnpm test:rls`, or with a local stack up:
 *   pnpm --filter @playa-os/db exec vitest run src/__tests__/packing-template-rls.integration.test.ts
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin, dbRls } from "../client";
import { buildRlsToken } from "../rls";
import { randomUUID } from "node:crypto";

const hasRls = !!process.env.DATABASE_URL_RLS;

// Stable-ish identifiers so a failed teardown is easy to clean up.
const SUFFIX = "packing_template_rls_pilot";

describe.skipIf(!hasRls)("packing template RLS — org and user scopes (integration)", () => {
  let orgAId: string;
  let orgBId: string;
  let userAId: string;
  let userBId: string;

  let hideOrgAId: string;
  let hideOrgBId: string;
  let hideUserAId: string;
  let hideUserBId: string;
  let joinAId: string;
  let statusAId: string;
  let statusBId: string;

  beforeAll(async () => {
    // Seed two organizations for org-scoped hide tests
    const orgARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES (
        'Packing Test — Org A',
        ${`packing-test-org-a-${SUFFIX}`}
      )
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    orgAId = orgARows[0].id;

    const orgBRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES (
        'Packing Test — Org B',
        ${`packing-test-org-b-${SUFFIX}`}
      )
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    orgBId = orgBRows[0].id;

    // Seed auth.users for user-scoped hide and status tests
    userAId = randomUUID();
    userBId = randomUUID();

    for (const [userId, label] of [
      [userAId, "a"],
      [userBId, "b"],
    ] as const) {
      await dbAdmin.execute(sql`
        INSERT INTO auth.users (id, email)
        VALUES (${userId}, ${`${label}+packing+${SUFFIX}@example.com`})
        ON CONFLICT (id) DO NOTHING
      `);
    }

    // Seed global_accounts for both users
    for (const [userId, label] of [
      [userAId, "a"],
      [userBId, "b"],
    ] as const) {
      await dbAdmin.execute(sql`
        INSERT INTO public.global_accounts (id, email)
        VALUES (${userId}, ${`${label}+packing+${SUFFIX}@example.com`})
        ON CONFLICT (id) DO NOTHING
      `);
    }

    // Seed packing_template_hides_org: one hide per org
    const hideOrgARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO packing_template_hides_org (org_id, slug)
      VALUES (${orgAId}, ${`hide-org-a-${SUFFIX}`})
      ON CONFLICT (org_id, slug) DO UPDATE SET org_id = EXCLUDED.org_id
      RETURNING id
    `);
    hideOrgAId = hideOrgARows[0].id;

    const hideOrgBRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO packing_template_hides_org (org_id, slug)
      VALUES (${orgBId}, ${`hide-org-b-${SUFFIX}`})
      ON CONFLICT (org_id, slug) DO UPDATE SET org_id = EXCLUDED.org_id
      RETURNING id
    `);
    hideOrgBId = hideOrgBRows[0].id;

    // Seed packing_template_hides_user: one hide per user
    const hideUserARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO packing_template_hides_user (supabase_user_id, slug)
      VALUES (${userAId}, ${`hide-user-a-${SUFFIX}`})
      ON CONFLICT (supabase_user_id, slug) DO UPDATE SET supabase_user_id = EXCLUDED.supabase_user_id
      RETURNING id
    `);
    hideUserAId = hideUserARows[0].id;

    const hideUserBRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO packing_template_hides_user (supabase_user_id, slug)
      VALUES (${userBId}, ${`hide-user-b-${SUFFIX}`})
      ON CONFLICT (supabase_user_id, slug) DO UPDATE SET supabase_user_id = EXCLUDED.supabase_user_id
      RETURNING id
    `);
    hideUserBId = hideUserBRows[0].id;

    // Seed packing_template_source_joins_user: user A joins 'community', user B does not
    const joinARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO packing_template_source_joins_user (supabase_user_id, source_list)
      VALUES (${userAId}, 'community')
      ON CONFLICT (supabase_user_id, source_list) DO UPDATE SET supabase_user_id = EXCLUDED.supabase_user_id
      RETURNING id
    `);
    joinAId = joinARows[0].id;

    // Seed packing_item_status: one status per user
    const statusARows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO packing_item_status (supabase_user_id, slug, year, status)
      VALUES (${userAId}, ${`status-a-${SUFFIX}`}, 2099, 'need')
      ON CONFLICT (supabase_user_id, slug, year) DO UPDATE SET status = EXCLUDED.status
      RETURNING id
    `);
    statusAId = statusARows[0].id;

    const statusBRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO packing_item_status (supabase_user_id, slug, year, status)
      VALUES (${userBId}, ${`status-b-${SUFFIX}`}, 2099, 'have')
      ON CONFLICT (supabase_user_id, slug, year) DO UPDATE SET status = EXCLUDED.status
      RETURNING id
    `);
    statusBId = statusBRows[0].id;
  });

  afterAll(async () => {
    // Reverse dependency order: delete rows, then users, then orgs
    if (statusAId) await dbAdmin.execute(sql`DELETE FROM packing_item_status WHERE id = ${statusAId}`);
    if (statusBId) await dbAdmin.execute(sql`DELETE FROM packing_item_status WHERE id = ${statusBId}`);
    if (joinAId) await dbAdmin.execute(sql`DELETE FROM packing_template_source_joins_user WHERE id = ${joinAId}`);
    if (hideUserAId) await dbAdmin.execute(sql`DELETE FROM packing_template_hides_user WHERE id = ${hideUserAId}`);
    if (hideUserBId) await dbAdmin.execute(sql`DELETE FROM packing_template_hides_user WHERE id = ${hideUserBId}`);
    if (hideOrgAId) await dbAdmin.execute(sql`DELETE FROM packing_template_hides_org WHERE id = ${hideOrgAId}`);
    if (hideOrgBId) await dbAdmin.execute(sql`DELETE FROM packing_template_hides_org WHERE id = ${hideOrgBId}`);
    if (userAId) await dbAdmin.execute(sql`DELETE FROM public.global_accounts WHERE id = ${userAId}`);
    if (userBId) await dbAdmin.execute(sql`DELETE FROM public.global_accounts WHERE id = ${userBId}`);
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id IN (${userAId}, ${userBId})`);
    if (orgAId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgAId}`);
    if (orgBId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgBId}`);
  });

  // ---------------------------------------------------------------------------
  // packing_template_hides_org: org-scoped hides
  // ---------------------------------------------------------------------------

  it("packing_template_hides_org: same-org SELECT returns the row", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_template_hides_org WHERE id = ${hideOrgAId}`),
    );
    expect(rows.length).toBe(1);
    expect(rows[0]?.id).toBe(hideOrgAId);
  });

  it("packing_template_hides_org: cross-org SELECT is blocked by RLS", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_template_hides_org WHERE id = ${hideOrgBId}`),
    );
    expect(rows.length).toBe(0);
  });

  it("packing_template_hides_org: same-org INSERT succeeds", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const newSlug = `hide-org-insert-${SUFFIX}`;
    await dbRls.rls(token, (tx) =>
      tx.execute(sql`
        INSERT INTO packing_template_hides_org (org_id, slug)
        VALUES (${orgAId}, ${newSlug})
        ON CONFLICT (org_id, slug) DO NOTHING
      `),
    );

    // Verify it can be read back
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_template_hides_org WHERE slug = ${newSlug}`),
    );
    expect(rows.length).toBe(1);

    // Clean up
    await dbAdmin.execute(sql`DELETE FROM packing_template_hides_org WHERE slug = ${newSlug}`);
  });

  it("packing_template_hides_org: cross-org INSERT is rejected by WITH CHECK", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const newSlug = `hide-org-cross-insert-${SUFFIX}`;

    let wasRejected = false;
    try {
      await dbRls.rls(token, (tx) =>
        tx.execute(sql`
          INSERT INTO packing_template_hides_org (org_id, slug)
          VALUES (${orgBId}, ${newSlug})
        `),
      );
    } catch {
      // Expected: WITH CHECK should reject this
      wasRejected = true;
    }

    expect(wasRejected).toBe(true);
  });

  // ---------------------------------------------------------------------------
  // packing_template_hides_user: user-scoped hides
  // ---------------------------------------------------------------------------

  it("packing_template_hides_user: same-user SELECT returns the row", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_template_hides_user WHERE id = ${hideUserAId}`),
    );
    expect(rows.length).toBe(1);
    expect(rows[0]?.id).toBe(hideUserAId);
  });

  it("packing_template_hides_user: cross-user SELECT is blocked by RLS", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_template_hides_user WHERE id = ${hideUserBId}`),
    );
    expect(rows.length).toBe(0);
  });

  it("packing_template_hides_user: same-user INSERT succeeds", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const newSlug = `hide-user-insert-${SUFFIX}`;
    await dbRls.rls(token, (tx) =>
      tx.execute(sql`
        INSERT INTO packing_template_hides_user (supabase_user_id, slug)
        VALUES (${userAId}, ${newSlug})
        ON CONFLICT (supabase_user_id, slug) DO NOTHING
      `),
    );

    // Verify it can be read back
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_template_hides_user WHERE slug = ${newSlug}`),
    );
    expect(rows.length).toBe(1);

    // Clean up
    await dbAdmin.execute(sql`DELETE FROM packing_template_hides_user WHERE slug = ${newSlug}`);
  });

  it("packing_template_hides_user: cross-user INSERT is rejected by WITH CHECK", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const newSlug = `hide-user-cross-insert-${SUFFIX}`;

    let wasRejected = false;
    try {
      await dbRls.rls(token, (tx) =>
        tx.execute(sql`
          INSERT INTO packing_template_hides_user (supabase_user_id, slug)
          VALUES (${userBId}, ${newSlug})
        `),
      );
    } catch {
      // Expected: WITH CHECK should reject this
      wasRejected = true;
    }

    expect(wasRejected).toBe(true);
  });

  // ---------------------------------------------------------------------------
  // packing_template_source_joins_user: user-scoped source joins
  // ---------------------------------------------------------------------------

  it("packing_template_source_joins_user: same-user SELECT returns the row", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_template_source_joins_user WHERE id = ${joinAId}`),
    );
    expect(rows.length).toBe(1);
    expect(rows[0]?.id).toBe(joinAId);
  });

  it("packing_template_source_joins_user: cross-user SELECT is blocked by RLS", async () => {
    const token = buildRlsToken({ supabaseUserId: userBId, orgId: orgBId });
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_template_source_joins_user WHERE id = ${joinAId}`),
    );
    expect(rows.length).toBe(0);
  });

  it("packing_template_source_joins_user: same-user INSERT succeeds", async () => {
    const token = buildRlsToken({ supabaseUserId: userBId, orgId: orgBId });
    await dbRls.rls(token, (tx) =>
      tx.execute(sql`
        INSERT INTO packing_template_source_joins_user (supabase_user_id, source_list)
        VALUES (${userBId}, 'community')
        ON CONFLICT (supabase_user_id, source_list) DO NOTHING
      `),
    );

    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_template_source_joins_user WHERE supabase_user_id = ${userBId}`),
    );
    expect(rows.length).toBe(1);

    // Clean up — this row is user B's, not part of the shared fixture cleaned up in afterAll.
    await dbAdmin.execute(sql`DELETE FROM packing_template_source_joins_user WHERE supabase_user_id = ${userBId}`);
  });

  it("packing_template_source_joins_user: cross-user INSERT is rejected by WITH CHECK", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });

    let wasRejected = false;
    try {
      await dbRls.rls(token, (tx) =>
        tx.execute(sql`
          INSERT INTO packing_template_source_joins_user (supabase_user_id, source_list)
          VALUES (${userBId}, 'community')
        `),
      );
    } catch {
      wasRejected = true;
    }

    expect(wasRejected).toBe(true);
  });

  // ---------------------------------------------------------------------------
  // packing_item_status: user-scoped unified status with single FOR ALL policy
  // ---------------------------------------------------------------------------

  it("packing_item_status: same-user SELECT returns the row", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_item_status WHERE id = ${statusAId}`),
    );
    expect(rows.length).toBe(1);
    expect(rows[0]?.id).toBe(statusAId);
  });

  it("packing_item_status: cross-user SELECT is blocked by RLS", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM packing_item_status WHERE id = ${statusBId}`),
    );
    expect(rows.length).toBe(0);
  });

  it("packing_item_status: same-user UPDATE succeeds", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    await dbRls.rls(token, (tx) =>
      tx.execute(sql`
        UPDATE packing_item_status
        SET status = 'have'
        WHERE id = ${statusAId}
      `),
    );

    // Verify the update persisted
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT status FROM packing_item_status WHERE id = ${statusAId}`),
    );
    expect(rows[0]?.status).toBe("have");

    // Restore original value for other tests
    await dbAdmin.execute(sql`UPDATE packing_item_status SET status = 'need' WHERE id = ${statusAId}`);
  });

  it("packing_item_status: cross-user UPDATE affects 0 rows (blocked by RLS)", async () => {
    const token = buildRlsToken({ supabaseUserId: userAId, orgId: orgAId });
    // Attempt UPDATE as user A on user B's row — RLS blocks it, so UPDATE affects 0 rows
    await dbRls.rls(token, (tx) =>
      tx.execute(sql`
        UPDATE packing_item_status
        SET status = 'packed'
        WHERE id = ${statusBId}
      `),
    );

    // Verify status was NOT changed — row is only visible to user B
    const rows = await dbAdmin.execute(sql`SELECT status FROM packing_item_status WHERE id = ${statusBId}`);
    expect(rows[0]?.status).toBe("have");
  });

  // ---------------------------------------------------------------------------
  // getResolvedPackingList: joined sources actually change what's returned
  // ---------------------------------------------------------------------------

  describe("getResolvedPackingList — source filtering", () => {
    const communitySlug = `community-item-${SUFFIX}`;

    beforeAll(async () => {
      await dbAdmin.execute(sql`
        INSERT INTO packing_template_items (slug, category, name, source_list)
        VALUES (${communitySlug}, 'Test', 'Community-only test item', 'community')
        ON CONFLICT (slug) DO UPDATE SET source_list = EXCLUDED.source_list
      `);
    });

    afterAll(async () => {
      await dbAdmin.execute(sql`DELETE FROM packing_template_items WHERE slug = ${communitySlug}`);
    });

    it("includes a community item for a user who joined 'community'", async () => {
      const { getResolvedPackingList } = await import("../queries/packing-composition");
      const items = await getResolvedPackingList({
        supabaseUserId: userAId,
        orgId: null,
        year: 2099,
        shelterScope: { kind: "none" },
      });
      expect(items.some((item) => item.slug === communitySlug)).toBe(true);
    });

    it("omits the same community item for a user who has not joined 'community'", async () => {
      const { getResolvedPackingList } = await import("../queries/packing-composition");
      const items = await getResolvedPackingList({
        supabaseUserId: userBId,
        orgId: null,
        year: 2099,
        shelterScope: { kind: "none" },
      });
      expect(items.some((item) => item.slug === communitySlug)).toBe(false);
    });
  });
});
