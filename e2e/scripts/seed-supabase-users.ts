/* biome-ignore-all lint/suspicious/noConsole: CLI script - console is the primary interface */

/**
 * Idempotent E2E seed: creates 3 Supabase Auth users + 1 org + 3 profiles,
 * plus an active camp year and attending member_camp_years rows (PLA-1078). The two annual
 * tables are written through withAnnualMirrorWrite (playa-0i3qp.11.5.18): the REJECT-mode guard
 * refuses an unflagged write to them.
 *
 * Run: pnpm tsx e2e/scripts/seed-supabase-users.ts
 *
 * Required env, loaded from .env.local:
 *   DATABASE_URL
 *   SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL
 *   SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY
 */

import { config as loadEnv } from "dotenv";

import { assertLocalUrl, openSeedDb, withAnnualMirrorWrite } from "../helpers/annual-mirror-seed";

loadEnv({ path: ".env.local" });

const E2E_PASSWORD = process.env.E2E_SUPABASE_PASSWORD ?? "Test-Pwd-E2E-2026!";
const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;

const ROLES = [
  {
    key: "owner",
    id: "e2e00000-0000-0000-0000-000000000101",
    email: "e2e-owner@playaos.test",
    role: "super_admin",
    firstName: "Owner",
    lastName: "Test",
  },
  {
    key: "admin",
    id: "e2e00000-0000-0000-0000-000000000102",
    email: "e2e-admin@playaos.test",
    role: "admin",
    firstName: "Admin",
    lastName: "Test",
  },
  {
    key: "member",
    id: "e2e00000-0000-0000-0000-000000000103",
    email: "e2e-member@playaos.test",
    role: "member",
    firstName: "Member",
    lastName: "Test",
  },
] as const;

const ORG_SLUG = "e2e-test-camp";
const ORG_NAME = "E2E Test Camp";

interface SeedReport {
  supabaseUsers: Record<string, string>;
  orgId: string;
  profiles: Record<string, string>;
}

function requireEnv(value: string | undefined, name: string): string {
  if (!value) throw new Error(`${name} missing - check .env.local`);
  return value;
}

async function supabaseAdminRequest(path: string, init: RequestInit = {}) {
  const supabaseUrl = requireEnv(SUPABASE_URL, "SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL").replace(/\/$/, "");
  assertLocalUrl(supabaseUrl, "SUPABASE_URL");
  const serviceKey = requireEnv(SERVICE_KEY, "SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY");
  return fetch(`${supabaseUrl}${path}`, {
    ...init,
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
}

async function ensureSupabaseUser(user: (typeof ROLES)[number]): Promise<string> {
  const payload = {
    email: user.email,
    password: E2E_PASSWORD,
    email_confirm: true,
    user_metadata: {
      first_name: user.firstName,
      last_name: user.lastName,
      name: `${user.firstName} ${user.lastName}`,
    },
  };

  const updateResponse = await supabaseAdminRequest(`/auth/v1/admin/users/${user.id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  if (updateResponse.ok) return user.id;

  const createResponse = await supabaseAdminRequest("/auth/v1/admin/users", {
    method: "POST",
    body: JSON.stringify({ id: user.id, ...payload }),
  });
  if (createResponse.ok) return user.id;

  const body = await createResponse.text();
  throw new Error(`Failed to create Supabase user ${user.email}: ${createResponse.status} ${body}`);
}

async function main(): Promise<SeedReport> {
  const sql = openSeedDb(requireEnv(process.env.DATABASE_URL, "DATABASE_URL"));

  console.log("-> Ensuring Supabase Auth users...");
  const supabaseUsers: Record<string, string> = {};
  for (const role of ROLES) {
    const id = await ensureSupabaseUser(role);
    supabaseUsers[role.key] = id;
    console.log(`  - ${role.key.padEnd(7)} ${role.email} -> ${id}`);
  }

  console.log("\n-> Ensuring DB organization row...");
  const ownerSupabaseUserId = supabaseUsers.owner;
  const orgRows = await sql<{ id: string }[]>`
    INSERT INTO organizations (name, slug, owner_supabase_user_id)
    VALUES (${ORG_NAME}, ${ORG_SLUG}, ${ownerSupabaseUserId})
    ON CONFLICT (slug) DO UPDATE SET
      owner_supabase_user_id = EXCLUDED.owner_supabase_user_id,
      updated_at = NOW()
    RETURNING id
  `;
  const orgId = orgRows[0].id;
  console.log(`  - DB org ${ORG_SLUG} -> ${orgId}`);

  console.log("\n-> Ensuring profiles...");
  const profileIds: Record<string, string> = {};
  for (const role of ROLES) {
    const supabaseUserId = supabaseUsers[role.key];
    const referralCode = `E2E${role.key.toUpperCase()}`.slice(0, 12);
    // Profile gate requires phone / emergency / dietary / tshirt once attendance
    // is answered — seed those so member shell chrome tests leave the gate.
    let result = await sql<{ id: string }[]>`
      UPDATE profiles SET
        supabase_user_id = ${supabaseUserId},
        org_id = ${orgId},
        role = ${role.role},
        status = 'active',
        email = ${role.email},
        first_name = ${role.firstName},
        last_name = ${role.lastName},
        phone = COALESCE(phone, '+15555550100'),
        emergency_contact_name = COALESCE(emergency_contact_name, 'E2E Emergency'),
        emergency_contact_phone = COALESCE(emergency_contact_phone, '+15555550199'),
        dietary_restrictions = COALESCE(dietary_restrictions, ARRAY['none']::text[]),
        tshirt_size = COALESCE(tshirt_size, 'M'),
        is_test_account = true,
        updated_at = NOW()
      WHERE referral_code = ${referralCode}
      RETURNING id
    `;

    if (result.length === 0) {
      result = await sql<{ id: string }[]>`
      INSERT INTO profiles (
        id, email, supabase_user_id, org_id, role, status,
        first_name, last_name, referral_code, is_test_account,
        phone, emergency_contact_name, emergency_contact_phone,
        dietary_restrictions, tshirt_size
      )
      VALUES (
        gen_random_uuid(), ${role.email}, ${supabaseUserId}, ${orgId}, ${role.role}, 'active',
        ${role.firstName}, ${role.lastName}, ${referralCode}, true,
        '+15555550100', 'E2E Emergency', '+15555550199',
        ARRAY['none']::text[], 'M'
      )
      ON CONFLICT (supabase_user_id, org_id) WHERE supabase_user_id IS NOT NULL DO UPDATE SET
        role = EXCLUDED.role,
        email = EXCLUDED.email,
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        referral_code = EXCLUDED.referral_code,
        phone = COALESCE(profiles.phone, EXCLUDED.phone),
        emergency_contact_name = COALESCE(profiles.emergency_contact_name, EXCLUDED.emergency_contact_name),
        emergency_contact_phone = COALESCE(profiles.emergency_contact_phone, EXCLUDED.emergency_contact_phone),
        dietary_restrictions = COALESCE(profiles.dietary_restrictions, EXCLUDED.dietary_restrictions),
        tshirt_size = COALESCE(profiles.tshirt_size, EXCLUDED.tshirt_size),
        is_test_account = true,
        updated_at = NOW()
      RETURNING id
    `;
    }
    profileIds[role.key] = result[0].id;
    console.log(`  - ${role.key.padEnd(7)} role=${role.role.padEnd(11)} -> ${result[0].id}`);
  }

  // Budget/inventory/meetings and member shell chrome all key off an active
  // camp year + attendance. Without these rows the suite lands on empty-state
  // / gate shells and the smoke specs fail for the wrong reason.
  const campYear = new Date().getUTCFullYear();
  console.log(`\n-> Ensuring active camp year ${campYear}...`);
  // Unique partial index: only one active year per org. Demote others first.
  await withAnnualMirrorWrite(sql, async (tx) => {
    await tx`
      UPDATE camp_years
      SET status = 'planning'
      WHERE org_id = ${orgId} AND status = 'active' AND year <> ${campYear}
    `;
    await tx`
      INSERT INTO camp_years (year, status, org_id, started_at)
      VALUES (${campYear}, 'active', ${orgId}, NOW())
      ON CONFLICT (year, org_id) DO UPDATE SET
        status = 'active',
        started_at = COALESCE(camp_years.started_at, NOW())
    `;
  });
  console.log(`  - camp_years ${campYear} status=active`);

  console.log("\n-> Ensuring inventory locations...");
  await sql`SELECT seed_default_inventory_locations(${orgId}::uuid)`;
  console.log("  - inventory_locations seeded via seed_default_inventory_locations()");

  console.log("\n-> Ensuring member_camp_years attendance...");
  await withAnnualMirrorWrite(sql, async (tx) => {
    for (const role of ROLES) {
      const profileId = profileIds[role.key];
      await tx`
        INSERT INTO member_camp_years (
          user_id, year, org_id, attendance_response, transport_mode, shelter_wizard_done
        )
        VALUES (
          ${profileId}, ${campYear}, ${orgId}, 'attending', 'personal_vehicle', true
        )
        ON CONFLICT (user_id, year, org_id) DO UPDATE SET
          attendance_response = 'attending',
          transport_mode = COALESCE(member_camp_years.transport_mode, 'personal_vehicle'),
          shelter_wizard_done = true,
          updated_at = NOW()
      `;
      console.log(`  - ${role.key.padEnd(7)} attending ${campYear}`);
    }
  });

  await sql.end({ timeout: 5 });

  return { supabaseUsers, orgId, profiles: profileIds };
}

main()
  .then((report) => {
    console.log("\nSeed complete\n");
    console.log("Test users:");
    for (const role of ROLES) {
      console.log(`  ${role.key.padEnd(7)} ${role.email}`);
    }
    console.log(`\nOrg: ${ORG_SLUG} (id=${report.orgId})`);
    console.log("\nAdd to .env.local if not already there:");
    console.log(`  E2E_SUPABASE_PASSWORD=${E2E_PASSWORD}`);
    console.log(`  E2E_OWNER_EMAIL=${ROLES[0].email}`);
    console.log(`  E2E_ADMIN_EMAIL=${ROLES[1].email}`);
    console.log(`  E2E_MEMBER_EMAIL=${ROLES[2].email}`);
    console.log(`  E2E_ORG_SLUG=${ORG_SLUG}`);
    process.exit(0);
  })
  .catch((err) => {
    console.error("\nSeed failed:", err);
    process.exit(1);
  });
