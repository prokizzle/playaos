/**
 * Seed Apple Reviewer Test Accounts (WAF-58)
 *
 * Creates test accounts for App Store reviewers with password auth.
 * Idempotent — safe to re-run. Skips accounts that already exist.
 *
 * Usage:
 *   npx tsx scripts/seed-apple-reviewers.ts              # Create accounts
 *   npx tsx scripts/seed-apple-reviewers.ts --dry-run     # Preview only
 *
 * After running, add the member credentials to App Store Connect:
 *   App Review Information → Sign-In Required → Demo Account
 */

import { readFileSync } from "node:fs";

// Load .env.local
const envFile = readFileSync(".env.local", "utf-8");
for (const line of envFile.split("\n")) {
  const match = line.match(/^([^#=]+)=(.*)$/);
  if (match) {
    process.env[match[1].trim()] = match[2].trim();
  }
}

import { createClient } from "@supabase/supabase-js";

const DRY_RUN = process.argv.includes("--dry-run");

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!key) {
  console.error("Missing SUPABASE_SECRET_KEY or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const supabase = createClient(url, key);

const REVIEWER_PASSWORD = process.env.APPLE_REVIEWER_PASSWORD;
if (!REVIEWER_PASSWORD) {
  console.error("Missing APPLE_REVIEWER_PASSWORD; provide it through a private environment.");
  process.exit(1);
}

const ACCOUNTS = [
  {
    email: "apple-reviewer-member@feelingmindful.com",
    firstName: "Apple",
    lastName: "Reviewer",
    role: "member",
    status: "active",
  },
  {
    email: "apple-reviewer-applicant@feelingmindful.com",
    firstName: "Apple",
    lastName: "Applicant",
    role: "applicant",
    status: "active",
  },
] as const;

async function ensureAccount(account: (typeof ACCOUNTS)[number]) {
  // Check if profile already exists
  const { data: existing } = await supabase
    .from("profiles")
    .select("id, email, role")
    .eq("email", account.email)
    .maybeSingle();

  if (existing) {
    console.log(`  ✓ Already exists: ${account.email} (${existing.role})`);
    return existing.id;
  }

  if (DRY_RUN) {
    console.log(`  [dry-run] Would create: ${account.email} (${account.role})`);
    return null;
  }

  // Create auth user with password
  const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
    email: account.email,
    password: REVIEWER_PASSWORD,
    email_confirm: true,
    user_metadata: {
      name: `${account.firstName} ${account.lastName}`,
    },
    app_metadata: {
      role: account.role,
    },
  });

  if (authError || !authUser.user) {
    console.error(`  ✗ Failed to create auth user: ${authError?.message}`);
    return null;
  }

  const userId = authUser.user.id;

  // Update profile (created by handle_new_user trigger) with role and test flag
  const { error: profileError } = await supabase
    .from("profiles")
    .update({
      role: account.role,
      status: account.status,
      is_test_account: true,
    })
    .eq("id", userId);

  if (profileError) {
    console.error(`  ✗ Failed to update profile: ${profileError.message}`);
    return null;
  }

  console.log(`  ✓ Created: ${account.email} (${account.role})`);
  return userId;
}

async function main() {
  console.log(DRY_RUN ? "=== Apple Reviewer Accounts (DRY RUN) ===" : "=== Creating Apple Reviewer Accounts ===");
  console.log(`Target: ${url}\n`);

  for (const account of ACCOUNTS) {
    await ensureAccount(account);
  }

  console.log("\n--- App Store Connect Demo Credentials ---");
  console.log(`Email:    ${ACCOUNTS[0].email}`);
  console.log("Password: supplied privately through APPLE_REVIEWER_PASSWORD (not logged)");
  console.log("Role:     Member (shows full app experience)");
  console.log("\nAdd these to: App Store Connect → App Review Information → Demo Account");
}

main().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
