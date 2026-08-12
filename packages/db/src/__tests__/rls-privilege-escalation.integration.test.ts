/**
 * Runtime check: members cannot escalate via UPDATE on privilege columns (PLA-1058).
 *
 * profiles_update RLS only constrains which row; it does not constrain which columns.
 * The BEFORE UPDATE trigger + column REVOKEs close the PostgREST self-escalation path.
 *
 * Requires:
 *   DATABASE_URL      → privileged role (seed + teardown + service writes)
 *   DATABASE_URL_RLS  → restricted `rls_client` role (authenticated subject)
 *
 * Run via `pnpm test:rls`, or with a local stack up:
 *   pnpm --filter @playa-os/db exec vitest run src/__tests__/rls-privilege-escalation.integration.test.ts
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin } from "../client";
import { buildRlsToken, createRlsClient } from "../rls";
import { randomUUID } from "node:crypto";

const hasRls = !!process.env.DATABASE_URL_RLS;
const SUFFIX = "pla1058_priv";

function errorChain(err: unknown): string {
  const chain: string[] = [];
  for (let e: unknown = err; e instanceof Error; e = (e as { cause?: unknown }).cause) {
    chain.push(e.message);
  }
  return chain.join(" | ");
}

describe.skipIf(!hasRls)("RLS — privilege self-escalation blocked (integration)", () => {
  let orgId: string;
  let profileId: string;
  const supabaseUserId = "10581058-1058-4058-8058-105810581058";
  const rls = createRlsClient(process.env.DATABASE_URL_RLS!);

  beforeAll(async () => {
    const orgRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES (
        'PLA-1058 Privilege Escalation Test',
        ${`rls-test-priv-${SUFFIX}`}
      )
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    orgId = orgRows[0].id;

    await dbAdmin.execute(sql`
      INSERT INTO auth.users (id, email)
      VALUES (${supabaseUserId}, ${`member+${SUFFIX}@example.com`})
      ON CONFLICT (id) DO NOTHING
    `);

    const requestedId = randomUUID();
    const profileRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO profiles (
        id, email, referral_code, org_id, supabase_user_id,
        first_name, last_name, role, status, is_developer, admin_roles
      )
      VALUES (
        ${requestedId},
        ${`member+${SUFFIX}@example.com`},
        ${`P${SUFFIX.slice(0, 10)}`},
        ${orgId},
        ${supabaseUserId},
        'Member',
        'M',
        'member',
        'active',
        false,
        '{}'::text[]
      )
      ON CONFLICT (supabase_user_id, org_id) WHERE supabase_user_id IS NOT NULL
        DO UPDATE SET
          first_name = EXCLUDED.first_name,
          role = 'member',
          status = 'active',
          is_developer = false,
          admin_roles = '{}'::text[]
      RETURNING id
    `);
    profileId = profileRows[0].id;
  });

  afterAll(async () => {
    if (profileId) await dbAdmin.execute(sql`DELETE FROM profiles WHERE id = ${profileId}`);
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id = ${supabaseUserId}`);
    if (orgId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
  });

  it("blocks authenticated role escalation on own profile", async () => {
    const token = buildRlsToken({ supabaseUserId, orgId });
    await expect(
      rls.rls(token, async (tx) => {
        await tx.execute(sql`
          UPDATE profiles SET role = 'admin' WHERE id = ${profileId}
        `);
      }),
    ).rejects.toSatisfy((err: unknown) => {
      const msg = errorChain(err).toLowerCase();
      return (
        msg.includes("admin-managed") ||
        msg.includes("permission denied") ||
        msg.includes("42501") ||
        msg.includes("insufficient_privilege")
      );
    });

    const rows = await dbAdmin.execute<{ role: string }>(sql`
      SELECT role FROM profiles WHERE id = ${profileId}
    `);
    expect(rows[0].role).toBe("member");
  });

  it("blocks authenticated is_developer / admin_roles / status changes", async () => {
    const token = buildRlsToken({ supabaseUserId, orgId });

    for (const [label, statement] of [
      ["is_developer", sql`UPDATE profiles SET is_developer = true WHERE id = ${profileId}`],
      ["admin_roles", sql`UPDATE profiles SET admin_roles = ARRAY['finance']::text[] WHERE id = ${profileId}`],
      ["status", sql`UPDATE profiles SET status = 'banned' WHERE id = ${profileId}`],
    ] as const) {
      await expect(
        rls.rls(token, async (tx) => {
          await tx.execute(statement);
        }),
        `expected ${label} update to be denied`,
      ).rejects.toBeTruthy();
    }

    const rows = await dbAdmin.execute<{
      is_developer: boolean;
      admin_roles: string[];
      status: string;
    }>(sql`
      SELECT is_developer, admin_roles, status FROM profiles WHERE id = ${profileId}
    `);
    expect(rows[0].is_developer).toBe(false);
    expect(rows[0].admin_roles ?? []).toEqual([]);
    expect(rows[0].status).toBe("active");
  });

  it("allows authenticated self-edit of first_name", async () => {
    const token = buildRlsToken({ supabaseUserId, orgId });
    await rls.rls(token, async (tx) => {
      await tx.execute(sql`
        UPDATE profiles SET first_name = 'Updated' WHERE id = ${profileId}
      `);
    });

    const rows = await dbAdmin.execute<{ first_name: string }>(sql`
      SELECT first_name FROM profiles WHERE id = ${profileId}
    `);
    expect(rows[0].first_name).toBe("Updated");

    // Restore seed name for later assertions / teardown clarity.
    await dbAdmin.execute(sql`
      UPDATE profiles SET first_name = 'Member' WHERE id = ${profileId}
    `);
  });

  it("allows privileged dbAdmin to set role", async () => {
    await dbAdmin.execute(sql`
      UPDATE profiles SET role = 'admin' WHERE id = ${profileId}
    `);
    const rows = await dbAdmin.execute<{ role: string }>(sql`
      SELECT role FROM profiles WHERE id = ${profileId}
    `);
    expect(rows[0].role).toBe("admin");

    await dbAdmin.execute(sql`
      UPDATE profiles SET role = 'member' WHERE id = ${profileId}
    `);
  });

  it("still blocks escalation after a blanket GRANT UPDATE (trigger is load-bearing)", async () => {
    // Simulate a later migration that re-grants every column and undoes the REVOKE.
    await dbAdmin.execute(sql`GRANT UPDATE ON public.profiles TO authenticated`);

    const token = buildRlsToken({ supabaseUserId, orgId });
    await expect(
      rls.rls(token, async (tx) => {
        await tx.execute(sql`
          UPDATE profiles SET role = 'super_admin' WHERE id = ${profileId}
        `);
      }),
    ).rejects.toSatisfy((err: unknown) => {
      const msg = errorChain(err).toLowerCase();
      return msg.includes("admin-managed") || msg.includes("42501") || msg.includes("insufficient_privilege");
    });

    const rows = await dbAdmin.execute<{ role: string }>(sql`
      SELECT role FROM profiles WHERE id = ${profileId}
    `);
    expect(rows[0].role).toBe("member");

    // Restore the second-layer REVOKE so local DB matches the migration end-state.
    await dbAdmin.execute(sql`
      REVOKE UPDATE (role, admin_roles, is_developer, status, id) ON public.profiles FROM authenticated
    `);
  });

  it("blocks authenticated self-insert as admin (profiles_insert RLS doesn't constrain privilege columns)", async () => {
    const insertSupabaseUserId = "10581058-1058-4058-8058-105810581059";
    await dbAdmin.execute(sql`
      INSERT INTO auth.users (id, email)
      VALUES (${insertSupabaseUserId}, ${`insert+${SUFFIX}@example.com`})
      ON CONFLICT (id) DO NOTHING
    `);
    const insertRequestedId = randomUUID();
    const token = buildRlsToken({ supabaseUserId: insertSupabaseUserId, orgId });

    try {
      await expect(
        rls.rls(token, async (tx) => {
          await tx.execute(sql`
            INSERT INTO profiles (
              id, email, referral_code, org_id, supabase_user_id,
              first_name, last_name, role, admin_roles
            )
            VALUES (
              ${insertRequestedId},
              ${`insert+${SUFFIX}@example.com`},
              ${`P${SUFFIX.slice(0, 9)}i`},
              ${orgId},
              ${insertSupabaseUserId},
              'Escalator',
              'M',
              'admin',
              '{}'::text[]
            )
          `);
        }),
      ).rejects.toSatisfy((err: unknown) => {
        const msg = errorChain(err).toLowerCase();
        return (
          msg.includes("admin-managed") ||
          msg.includes("permission denied") ||
          msg.includes("42501") ||
          msg.includes("insufficient_privilege")
        );
      });

      const rows = await dbAdmin.execute<{ id: string }>(sql`
        SELECT id FROM profiles WHERE supabase_user_id = ${insertSupabaseUserId}
      `);
      expect(rows).toHaveLength(0);
    } finally {
      await dbAdmin.execute(sql`DELETE FROM profiles WHERE supabase_user_id = ${insertSupabaseUserId}`);
      await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id = ${insertSupabaseUserId}`);
    }
  });

  it("ignores a client-supplied id on authenticated self-insert (no column default, unconstrained by RLS)", async () => {
    const insertSupabaseUserId = "10581058-1058-4058-8058-105810581060";
    await dbAdmin.execute(sql`
      INSERT INTO auth.users (id, email)
      VALUES (${insertSupabaseUserId}, ${`insert2+${SUFFIX}@example.com`})
      ON CONFLICT (id) DO NOTHING
    `);
    const requestedId = randomUUID();
    const token = buildRlsToken({ supabaseUserId: insertSupabaseUserId, orgId });

    try {
      await rls.rls(token, async (tx) => {
        await tx.execute(sql`
          INSERT INTO profiles (
            id, email, referral_code, org_id, supabase_user_id,
            first_name, last_name
          )
          VALUES (
            ${requestedId},
            ${`insert2+${SUFFIX}@example.com`},
            ${`P${SUFFIX.slice(0, 8)}i2`},
            ${orgId},
            ${insertSupabaseUserId},
            'SelfInsert',
            'M'
          )
        `);
      });

      const rows = await dbAdmin.execute<{ id: string }>(sql`
        SELECT id FROM profiles WHERE supabase_user_id = ${insertSupabaseUserId}
      `);
      expect(rows).toHaveLength(1);
      expect(rows[0].id).not.toBe(requestedId);
    } finally {
      await dbAdmin.execute(sql`DELETE FROM profiles WHERE supabase_user_id = ${insertSupabaseUserId}`);
      await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id = ${insertSupabaseUserId}`);
    }
  });
});
