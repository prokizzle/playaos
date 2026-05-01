/* biome-ignore-all lint/suspicious/noConsole: CLI script — console is the primary interface */

/**
 * Idempotent E2E seed: creates 3 Clerk users + 1 Supabase org + 3 profiles.
 *
 * Run: pnpm tsx e2e/scripts/seed-clerk-users.ts
 *
 * Idempotency: each step checks for existing rows and updates instead of
 * duplicating. Safe to run repeatedly between test runs.
 *
 * Required env (loaded from .env.local):
 *   CLERK_SECRET_KEY  — to create users via Clerk Backend API
 *   DATABASE_URL      — local Supabase Postgres
 */

import { createClerkClient } from "@clerk/backend";
import { config as loadEnv } from "dotenv";
import postgres from "postgres";

loadEnv({ path: ".env.local" });

const E2E_PASSWORD = process.env.E2E_CLERK_PASSWORD ?? "Test-Pwd-E2E-2026!";

// Use Clerk's "+clerk_test@example.com" pattern — dev instances auto-verify
// these emails and accept them for sign-in via Backend API server tokens.
const ROLES = [
  {
    key: "owner",
    email: "e2e-owner+clerk_test@example.com",
    role: "super_admin",
    firstName: "Owner",
    lastName: "Test",
  },
  {
    key: "admin",
    email: "e2e-admin+clerk_test@example.com",
    role: "admin",
    firstName: "Admin",
    lastName: "Test",
  },
  {
    key: "member",
    email: "e2e-member+clerk_test@example.com",
    role: "member",
    firstName: "Member",
    lastName: "Test",
  },
] as const;

const ORG_SLUG = "e2e-test-camp";
const ORG_NAME = "E2E Test Camp";

interface SeedReport {
  clerkUsers: Record<string, string>; // role key → clerk user id
  orgId: string;
  profiles: Record<string, string>; // role key → profile uuid
}

async function ensureClerkUser(
  clerk: ReturnType<typeof createClerkClient>,
  email: string,
  password: string,
  firstName: string,
  lastName: string,
): Promise<string> {
  const existing = await clerk.users.getUserList({ emailAddress: [email], limit: 1 });
  if (existing.data.length > 0) {
    const user = existing.data[0];
    // Reset the password each run so tests have a known credential
    try {
      await clerk.users.updateUser(user.id, { password });
    } catch (err) {
      // Some Clerk plans block password update via API in dev. The user can
      // still be signed in via the testing token + emailAddress flow.
      console.warn(`  ! Could not reset password for ${email}: ${(err as Error).message}`);
    }
    return user.id;
  }

  const created = await clerk.users.createUser({
    emailAddress: [email],
    password,
    firstName,
    lastName,
    skipPasswordChecks: true,
    skipPasswordRequirement: false,
  });
  return created.id;
}

async function main(): Promise<SeedReport> {
  const clerkSecret = process.env.CLERK_SECRET_KEY;
  if (!clerkSecret) throw new Error("CLERK_SECRET_KEY missing — check .env.local");
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL missing — check .env.local");

  const clerk = createClerkClient({ secretKey: clerkSecret });
  const sql = postgres(databaseUrl, { max: 1 });

  console.log("→ Ensuring Clerk users...");
  const clerkUsers: Record<string, string> = {};
  for (const r of ROLES) {
    const id = await ensureClerkUser(clerk, r.email, E2E_PASSWORD, r.firstName, r.lastName);
    clerkUsers[r.key] = id;
    console.log(`  ✓ ${r.key.padEnd(7)} ${r.email} → ${id}`);
  }

  console.log("\n→ Ensuring Clerk organization...");
  const ownerClerkId = clerkUsers.owner;

  // Find existing Clerk org by slug, or create it. Clerk's slug must be unique.
  // The Backend SDK doesn't expose a slug filter, so we list and filter. Limit
  // is 500 to cover busy dev tenants; if you somehow have >500 orgs, prefer to
  // create the test org manually and set its ID via env.
  let clerkOrgId: string;
  const existingOrgs = await clerk.organizations.getOrganizationList({ limit: 500 });
  const found = existingOrgs.data.find((o) => o.slug === ORG_SLUG);
  if (found) {
    clerkOrgId = found.id;
    console.log(`  ✓ existing Clerk org ${ORG_SLUG} → ${clerkOrgId}`);
  } else {
    const created = await clerk.organizations.createOrganization({
      name: ORG_NAME,
      slug: ORG_SLUG,
      createdBy: ownerClerkId,
    });
    clerkOrgId = created.id;
    console.log(`  ✓ created Clerk org ${ORG_SLUG} → ${clerkOrgId}`);
  }

  // Add admin and member as Clerk org members. Clerk's createdBy auto-adds the
  // owner as admin, but admin/member need explicit membership rows. Idempotent:
  // skip if membership already exists.
  for (const r of ROLES) {
    if (r.key === "owner") continue;
    const userId = clerkUsers[r.key];
    // Map our app role → Clerk org role. Clerk's standard roles are
    // "org:admin" and "org:member". Our DB-level role distinction (admin vs
    // super_admin) is independent of Clerk's RBAC.
    const clerkOrgRole = r.role === "admin" || r.role === "super_admin" ? "org:admin" : "org:member";
    try {
      await clerk.organizations.createOrganizationMembership({
        organizationId: clerkOrgId,
        userId,
        role: clerkOrgRole,
      });
      console.log(`  ✓ added ${r.key} to Clerk org as ${clerkOrgRole}`);
    } catch (err) {
      // Check both the top-level message and Clerk's structured error code/array
      const errMsg = (err as Error).message ?? "";
      const clerkErr = err as { errors?: Array<{ code?: string; message?: string }> };
      const isAlreadyMember =
        errMsg.includes("already") ||
        errMsg.includes("exists") ||
        clerkErr.errors?.some((e) => e.code === "already_a_member_in_organization");
      if (isAlreadyMember) {
        console.log(`  ✓ ${r.key} already member of Clerk org`);
      } else {
        throw err;
      }
    }
  }

  console.log("\n→ Ensuring DB organization row...");
  const orgRows = await sql<{ id: string }[]>`
    INSERT INTO organizations (clerk_org_id, name, slug, owner_clerk_user_id)
    VALUES (${clerkOrgId}, ${ORG_NAME}, ${ORG_SLUG}, ${ownerClerkId})
    ON CONFLICT (slug) DO UPDATE SET
      clerk_org_id = EXCLUDED.clerk_org_id,
      owner_clerk_user_id = EXCLUDED.owner_clerk_user_id,
      updated_at = NOW()
    RETURNING id
  `;
  const orgId = orgRows[0].id;
  console.log(`  ✓ DB org ${ORG_SLUG} → ${orgId}`);

  console.log("\n→ Ensuring profiles...");
  const profileIds: Record<string, string> = {};
  for (const r of ROLES) {
    const clerkUserId = clerkUsers[r.key];
    const referralCode = `E2E${r.key.toUpperCase()}`.slice(0, 12);
    const result = await sql<{ id: string }[]>`
      INSERT INTO profiles (
        id, email, clerk_user_id, org_id, role, status,
        first_name, last_name, referral_code
      )
      VALUES (
        gen_random_uuid(), ${r.email}, ${clerkUserId}, ${orgId}, ${r.role}, 'active',
        ${r.firstName}, ${r.lastName}, ${referralCode}
      )
      ON CONFLICT (clerk_user_id, org_id) DO UPDATE SET
        role = EXCLUDED.role,
        email = EXCLUDED.email,
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        updated_at = NOW()
      RETURNING id
    `;
    profileIds[r.key] = result[0].id;
    console.log(`  ✓ ${r.key.padEnd(7)} role=${r.role.padEnd(11)} → ${result[0].id}`);
  }

  await sql.end({ timeout: 5 });

  return { clerkUsers, orgId, profiles: profileIds };
}

main()
  .then((report) => {
    console.log("\n✓ Seed complete\n");
    console.log("Test users (password env: E2E_CLERK_PASSWORD):");
    for (const r of ROLES) {
      console.log(`  ${r.key.padEnd(7)} ${r.email}`);
    }
    console.log(`\nOrg: ${ORG_SLUG} (id=${report.orgId})`);
    console.log(`\nAdd to .env.local if not already there:`);
    console.log(`  E2E_CLERK_PASSWORD=${E2E_PASSWORD}`);
    console.log(`  E2E_CLERK_OWNER_EMAIL=${ROLES[0].email}`);
    console.log(`  E2E_CLERK_ADMIN_EMAIL=${ROLES[1].email}`);
    console.log(`  E2E_CLERK_MEMBER_EMAIL=${ROLES[2].email}`);
    console.log(`  E2E_ORG_SLUG=${ORG_SLUG}`);
    process.exit(0);
  })
  .catch((err) => {
    console.error("\n✗ Seed failed:", err);
    process.exit(1);
  });
