/**
 * Deterministic dev seed for local Supabase (PLA-342).
 *
 * Run via: pnpm db:seed
 * Guard: only runs outside production and against local hosts.
 *
 * Strategy: upsert (INSERT … ON CONFLICT DO UPDATE) all rows so the seed is
 * idempotent — re-running always restores the deterministic seed values.
 * All seed UUIDs are fixed constants.
 */

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema/schema";
import { authUsers, campYears, organizations, profiles } from "./schema/schema";

if (process.env.NODE_ENV === "production") {
  throw new Error("db:seed must not run in production");
}

const rawUrl = process.env.DATABASE_URL ?? "postgresql://postgres:postgres@localhost:54322/postgres";

// Reject connections to clearly non-local hosts.
const urlHost = new URL(rawUrl).hostname;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "host.docker.internal"]);
if (!LOCAL_HOSTS.has(urlHost)) {
  throw new Error(`db:seed refuses to connect to non-local host: ${urlHost}`);
}

// max: 1 — CLI tool only needs one connection.
// prepare: false — Supabase transaction pooler doesn't support prepared statements.
const sql = postgres(rawUrl, { max: 1, prepare: false });
const db = drizzle(sql, { schema });

// --- Fixed seed IDs (deterministic, valid hex UUIDs) --------------------------

const ORGS = [
  {
    id: "00000001-0000-0000-0000-000000000001",
    ownerSupabaseUserId: "00000003-0000-0001-0000-000000000001",
    name: "Camp Alpha",
    slug: "camp-alpha",
    plan: "camp" as const,
    campYear: 2026,
  },
  {
    id: "00000001-0000-0000-0000-000000000002",
    ownerSupabaseUserId: "00000003-0000-0002-0000-000000000001",
    name: "Desert Bloom Collective",
    slug: "desert-bloom",
    plan: "network" as const,
    campYear: 2025,
  },
] as const;

const MEMBER_TEMPLATES = [
  { firstName: "Alex", lastName: "Rivera", role: "super_admin", status: "active" },
  { firstName: "Jordan", lastName: "Chen", role: "admin", status: "active" },
  { firstName: "Sam", lastName: "Okafor", role: "admin", status: "approved" },
  { firstName: "Taylor", lastName: "Nguyen", role: "member", status: "active" },
  { firstName: "Morgan", lastName: "Patel", role: "member", status: "active" },
  { firstName: "Casey", lastName: "Williams", role: "member", status: "approved" },
  { firstName: "Drew", lastName: "Martinez", role: "member", status: "approved" },
  { firstName: "Riley", lastName: "Thompson", role: "member", status: "pending" },
  { firstName: "Quinn", lastName: "Jackson", role: "member", status: "pending" },
  { firstName: "Avery", lastName: "Davis", role: "member", status: "registered" },
  { firstName: "Peyton", lastName: "Anderson", role: "member", status: "inactive" },
  { firstName: "Reese", lastName: "Wilson", role: "applicant", status: "registered" },
  // Near-duplicate pair to exercise fuzzystrmatch
  { firstName: "Jon", lastName: "Smith", role: "member", status: "active" },
  { firstName: "John", lastName: "Smith", role: "member", status: "registered" },
  { firstName: "Jamie", lastName: "Brown", role: "member", status: "approved" },
] as const;

function makeProfileId(orgIdx: number, memberIdx: number): string {
  // Use only hex digits (0-9) so UUIDs pass PostgreSQL's strict uuid validation.
  return `00000002-0000-${String(orgIdx).padStart(4, "0")}-0000-${String(memberIdx).padStart(12, "0")}`;
}

function makeSupabaseUserId(orgIdx: number, memberIdx: number): string {
  return `00000003-0000-${String(orgIdx).padStart(4, "0")}-0000-${String(memberIdx).padStart(12, "0")}`;
}

function makeReferralCode(orgIdx: number, memberIdx: number): string {
  return `SEED${orgIdx}${String(memberIdx).padStart(7, "0")}`.slice(0, 12);
}

async function main() {
  // biome-ignore lint/suspicious/noConsole: CLI seed script
  console.log("🌱 Seeding dev database...");

  for (let orgIdx = 0; orgIdx < ORGS.length; orgIdx++) {
    const org = ORGS[orgIdx];
    // biome-ignore lint/suspicious/noConsole: CLI seed script
    console.log(`  Org ${orgIdx + 1}/${ORGS.length}: ${org.name}`);

    await db.insert(authUsers).values({ id: org.ownerSupabaseUserId }).onConflictDoNothing();

    // Upsert org — refresh all seed fields on conflict so re-runs stay in sync.
    await db
      .insert(organizations)
      .values({
        id: org.id,
        clerkOrgId: null,
        name: org.name,
        slug: org.slug,
        plan: org.plan,
        ownerClerkUserId: null,
        ownerSupabaseUserId: org.ownerSupabaseUserId,
      })
      .onConflictDoUpdate({
        target: organizations.id,
        set: {
          clerkOrgId: null,
          name: org.name,
          slug: org.slug,
          plan: org.plan,
          ownerClerkUserId: null,
          ownerSupabaseUserId: org.ownerSupabaseUserId,
        },
      });

    // Each org uses a distinct year to avoid the year-only PK conflict on camp_years.
    // Upsert so re-running the seed restores the deterministic status value.
    await db
      .insert(campYears)
      .values({ year: org.campYear, orgId: org.id, status: "planning" })
      .onConflictDoUpdate({ target: campYears.year, set: { orgId: org.id, status: "planning" } });

    // Upsert profiles — refresh all seed fields on conflict.
    for (let memberIdx = 0; memberIdx < MEMBER_TEMPLATES.length; memberIdx++) {
      const tmpl = MEMBER_TEMPLATES[memberIdx];
      const profileId = makeProfileId(orgIdx + 1, memberIdx + 1);
      const supabaseUserId = tmpl.role !== "applicant" ? makeSupabaseUserId(orgIdx + 1, memberIdx + 1) : null;
      const email = `${tmpl.firstName.toLowerCase()}.${tmpl.lastName.toLowerCase()}@seed-${org.slug}.example.com`;
      const referralCode = makeReferralCode(orgIdx + 1, memberIdx + 1);

      if (supabaseUserId) {
        await db.insert(authUsers).values({ id: supabaseUserId }).onConflictDoNothing();
      }

      await db
        .insert(profiles)
        .values({
          id: profileId,
          orgId: org.id,
          email,
          firstName: tmpl.firstName,
          lastName: tmpl.lastName,
          role: tmpl.role,
          status: tmpl.status,
          clerkUserId: null,
          supabaseUserId,
          referralCode,
          yearJoined: 2024,
          isTestAccount: true,
        })
        .onConflictDoUpdate({
          target: profiles.id,
          set: {
            orgId: org.id,
            email,
            firstName: tmpl.firstName,
            lastName: tmpl.lastName,
            role: tmpl.role,
            status: tmpl.status,
            clerkUserId: null,
            supabaseUserId,
            referralCode,
            yearJoined: 2024,
            isTestAccount: true,
          },
        });
    }

    // biome-ignore lint/suspicious/noConsole: CLI seed script
    console.log(`    ✓ ${MEMBER_TEMPLATES.length} profiles`);
  }

  // biome-ignore lint/suspicious/noConsole: CLI seed script
  console.log("✅ Seed complete.");
  await sql.end();
}

main().catch((err) => {
  // biome-ignore lint/suspicious/noConsole: CLI seed script
  console.error("Seed failed:", err);
  process.exit(1);
});
