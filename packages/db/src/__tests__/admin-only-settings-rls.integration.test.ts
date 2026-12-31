/**
 * Runtime RLS for app_config and suppressed_addresses (playa-pprs5, 20261228120000).
 *
 * Both SELECT policies used to be `org_id = current_org_id()` only, so any member of the camp
 * could read the camp's settings and its bounced/complained email addresses through dbRls.
 * They now also require current_is_org_admin(org_id).
 */

import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { dbAdmin, dbRls } from "../client";
import { buildRlsToken } from "../rls";
import { randomUUID } from "node:crypto";

const hasRls = !!process.env.DATABASE_URL_RLS;
const SUFFIX = "admin_only_settings_rls";

describe.skipIf(!hasRls)("app_config + suppressed_addresses admin-only RLS (integration)", () => {
  const adminUser = "b2b2b2b2-0000-4000-8000-000000000001";
  const memberUser = "b2b2b2b2-0000-4000-8000-000000000002";
  let orgId: string;

  beforeAll(async () => {
    const orgRows = await dbAdmin.execute<{ id: string }>(sql`
      INSERT INTO organizations (name, slug)
      VALUES ('Admin-only settings RLS', ${`org-${SUFFIX}`.replaceAll("_", "-")})
      ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
      RETURNING id
    `);
    orgId = orgRows[0].id;

    for (const [userId, label, role] of [
      [adminUser, "admin", "admin"],
      [memberUser, "member", "member"],
    ] as const) {
      await dbAdmin.execute(sql`
        INSERT INTO auth.users (id, email)
        VALUES (${userId}, ${`${label}+auth+${SUFFIX}@example.com`})
        ON CONFLICT (id) DO NOTHING
      `);
      await dbAdmin.execute(sql`
        INSERT INTO profiles (id, email, referral_code, org_id, supabase_user_id, first_name, last_name, role, status)
        VALUES (
          ${randomUUID()},
          ${`${label}+${SUFFIX}@example.com`},
          ${`AO${label.slice(0, 3).toUpperCase()}${SUFFIX.slice(0, 6)}`},
          ${orgId},
          ${userId},
          ${label},
          'Test',
          ${role},
          'active'
        )
        ON CONFLICT (supabase_user_id, org_id) WHERE supabase_user_id IS NOT NULL
          DO UPDATE SET role = EXCLUDED.role, status = EXCLUDED.status
      `);
    }

    await dbAdmin.execute(sql`
      INSERT INTO app_config (org_id, camp_google_calendar_name)
      VALUES (${orgId}, 'Camp calendar')
      ON CONFLICT (org_id) DO NOTHING
    `);
    await dbAdmin.execute(sql`
      INSERT INTO suppressed_addresses (address, org_id)
      VALUES (${`bounced+${SUFFIX}@example.com`}, ${orgId})
      ON CONFLICT (address, org_id) DO NOTHING
    `);
  });

  afterAll(async () => {
    if (orgId) {
      await dbAdmin.execute(sql`DELETE FROM suppressed_addresses WHERE org_id = ${orgId}`);
      await dbAdmin.execute(sql`DELETE FROM app_config WHERE org_id = ${orgId}`);
      await dbAdmin.execute(sql`DELETE FROM profiles WHERE org_id = ${orgId}`);
    }
    await dbAdmin.execute(sql`DELETE FROM auth.users WHERE id IN (${adminUser}, ${memberUser})`);
    if (orgId) await dbAdmin.execute(sql`DELETE FROM organizations WHERE id = ${orgId}`);
  });

  const countAs = async (userId: string, table: "app_config" | "suppressed_addresses") => {
    const token = buildRlsToken({ supabaseUserId: userId, orgId });
    const rows = await dbRls.rls(token, (tx) =>
      tx.execute(sql`SELECT id FROM ${sql.identifier(table)} WHERE org_id = ${orgId}`),
    );
    return rows.length;
  };

  it.each(["app_config", "suppressed_addresses"] as const)("a member cannot read %s", async (table) => {
    expect(await countAs(memberUser, table)).toBe(0);
  });

  it.each(["app_config", "suppressed_addresses"] as const)("an admin can read %s", async (table) => {
    expect(await countAs(adminUser, table)).toBe(1);
  });
});
