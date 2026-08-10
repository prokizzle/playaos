/**
 * Provisions the reviewer demo camp for the ChatGPT app-directory submission (PLA-1044).
 *
 * A directory reviewer has to run the camp-scoped cases in docs/connectors/reviewer-test-cases.md
 * (P4 roster read, P5 two-step approval), and those need an account holding an admin role in a
 * real camp. Pointing them at a live camp is not an option: `shapeMember()` returns every member's
 * name and email address, so a reviewer session over a real roster would ship real members' personal
 * data to OpenAI — flatly contradicting the privacy policy shipped in PLA-1051. Hence a camp whose
 * every member is invented.
 *
 * Run:
 *   DATABASE_URL=... NEXT_PUBLIC_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *     pnpm tsx scripts/seed-reviewer-demo.ts
 *
 * Idempotent: re-running against an existing demo org exits without writing.
 *
 * Rebuilding takes three steps, in this order, and skipping the last is the easy mistake:
 *
 *   1. delete the org's `profiles` rows — `profiles_org_id_organizations_id_fk` declares no ON
 *      DELETE action, so removing the org first aborts on a foreign-key violation;
 *   2. delete the `organizations` row;
 *   3. delete the Supabase auth user for REVIEWER_EMAIL. It lives outside the database, so no
 *      amount of SQL removes it, and leaving it behind makes the next run fail at `createUser()`
 *      on a duplicate email — with the org already gone, which reads as a bug rather than as
 *      leftover state.
 */

import { buildPresetFeatures, seedOrgAbilities } from "@playa-os/casl";
import {
  applications,
  campKeys,
  dbAdmin,
  organizations,
  profiles,
  seedDefaultChecklist,
  shifts,
  shiftTypes,
} from "@playa-os/db";
import { isDuplicateSupabaseUserError } from "@playa-os/portal-infra/supabase/admin";
import { createClient } from "@supabase/supabase-js";
import { eq } from "drizzle-orm";

import {
  isOrphanedReviewerAuthUser,
  REVIEWER_DEMO_APPLICANT_PROFILE_STATUS,
  REVIEWER_DEMO_ORG_SLUG,
  reviewerDemoMemberEmail,
  shiftYearFromIsoDate,
  shouldPrintSeedPassword,
} from "./seed-reviewer-demo.lib";
import { randomBytes, randomUUID } from "node:crypto";

const ORG_NAME = "Demo Camp Ember";
const ORG_SLUG = REVIEWER_DEMO_ORG_SLUG;
const PRESET = "theme_camp" as const;
const REVIEWER_EMAIL = "reviewer@demo.playaos.app";
const YEAR = 2026;

/**
 * Invented people. Names are deliberately unlike any real member of any real camp, and every row
 * carries `isTestAccount: true` so a later audit can tell synthetic rows from imported ones.
 *
 * These get no Supabase auth user — they are roster rows, the same shape a CSV import produces
 * (ADR-060). Only the reviewer needs to sign in.
 */
const MEMBERS = [
  { firstName: "Vesper", lastName: "Lindqvist", playaName: "Compass", role: "admin", yearJoined: 2019 },
  { firstName: "Osric", lastName: "Nakamura", playaName: "Kettle", role: "member", yearJoined: 2021 },
  { firstName: "Thandiwe", lastName: "Okonjo", playaName: "Bright", role: "member", yearJoined: 2018 },
  { firstName: "Caspian", lastName: "Moreau", playaName: "Ledger", role: "member", yearJoined: 2022 },
  { firstName: "Ingrid", lastName: "Halvorsen", playaName: "Tinder", role: "member", yearJoined: 2020 },
  { firstName: "Rafael", lastName: "Quintero", playaName: "Sundial", role: "member", yearJoined: 2023 },
  { firstName: "Marisol", lastName: "Ferreira", playaName: "Anvil", role: "member", yearJoined: 2017 },
  { firstName: "Dov", lastName: "Abramson", playaName: "Lantern", role: "member", yearJoined: 2024 },
] as const;

/** The applicant P5 approves. Separate from MEMBERS: pending, not yet on the roster. */
const APPLICANT = { firstName: "Priya", lastName: "Raghunathan", playaName: "Sparrow" } as const;

const SHIFTS = [
  { type: "Kitchen", date: `${YEAR}-08-30`, start: "08:00:00", end: "12:00:00", maxSlots: 6 },
  { type: "Kitchen", date: `${YEAR}-08-31`, start: "08:00:00", end: "12:00:00", maxSlots: 6 },
  { type: "Greeter", date: `${YEAR}-08-30`, start: "14:00:00", end: "18:00:00", maxSlots: 4 },
  { type: "Greeter", date: `${YEAR}-09-01`, start: "14:00:00", end: "18:00:00", maxSlots: 4 },
  { type: "Ice Run", date: `${YEAR}-08-31`, start: "06:00:00", end: "09:00:00", maxSlots: 2 },
] as const;

const referralCode = () => randomUUID().replace(/-/g, "").slice(0, 12);

/** Script output goes to stdout directly, matching the other scripts in this directory. */
function out(line = ""): void {
  process.stdout.write(`${line}\n`);
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} must be set`);
  return value;
}

/**
 * A URL-safe password with enough entropy that it is never the weak link, generated here rather
 * than chosen so no memorable-looking secret ends up committed or reused.
 */
function generatePassword(): string {
  return randomBytes(24).toString("base64url");
}

async function main(): Promise<void> {
  const supabaseUrl = requireEnv("NEXT_PUBLIC_SUPABASE_URL");
  const serviceKey = requireEnv("SUPABASE_SERVICE_ROLE_KEY");
  requireEnv("DATABASE_URL");

  const existing = await dbAdmin.query.organizations.findFirst({
    where: eq(organizations.slug, ORG_SLUG),
    columns: { id: true },
  });
  if (existing) {
    out(`Demo org "${ORG_SLUG}" already exists (${existing.id}). Nothing written.`);
    return;
  }

  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const password = generatePassword();

  // `email_confirm: true` is the load-bearing flag: without it the reviewer's first sign-in is
  // blocked behind a confirmation link sent to a domain that accepts no mail.
  const { data: created, error: authError } = await supabase.auth.admin.createUser({
    email: REVIEWER_EMAIL,
    password,
    email_confirm: true,
    user_metadata: { first_name: "PlayaOS", last_name: "Reviewer" },
  });
  if (authError || !created.user?.id) {
    // The org check above cannot catch this: the auth user lives outside the database, so a
    // teardown that drops the org without deleting it leaves the two out of step. Say which state
    // the caller is actually in rather than surfacing a raw "email address already registered",
    // which reads as a bug when the org was just deleted on purpose.
    // `existing` is always null here (early return above), but pass it so the orphan predicate
    // stays the single source of truth for "duplicate auth + no demo org".
    if (isOrphanedReviewerAuthUser(Boolean(existing), isDuplicateSupabaseUserError(authError))) {
      throw new Error(
        `An auth user for ${REVIEWER_EMAIL} already exists, but the demo org does not.\n` +
          "Delete that user (Supabase dashboard → Authentication → Users) and re-run. This script\n" +
          "does not adopt an existing user, because its password would be unknown and the reviewer\n" +
          "credentials it prints would be wrong.",
      );
    }
    throw new Error(`Failed to create the reviewer auth user: ${authError?.message ?? "no user returned"}`);
  }
  const reviewerUserId = created.user.id;

  try {
    await dbAdmin.transaction(async (tx) => {
      // Mirrors createOrg (apps/platform/src/app/orgs/new/actions.ts) so the demo camp is
      // indistinguishable from one created through the product: same features JSONB, same
      // ability seed, same default lists, same camp key.
      const featureAbility = buildPresetFeatures(PRESET);
      const features = featureAbility.rules.reduce<Record<string, boolean>>((acc, rule) => {
        acc[rule.subject as string] = !rule.inverted;
        return acc;
      }, {});

      const [org] = await tx
        .insert(organizations)
        .values({
          name: ORG_NAME,
          slug: ORG_SLUG,
          preset: PRESET,
          features,
          plan: "free",
          ownerSupabaseUserId: reviewerUserId,
          contactEmail: REVIEWER_EMAIL,
        })
        .returning();

      await seedOrgAbilities(org.id, tx);
      await seedDefaultChecklist(org.id, tx);
      await tx.insert(campKeys).values({
        orgId: org.id,
        key: `pk_live_${randomBytes(16).toString("hex")}`,
        name: "Default",
      });

      await tx.insert(profiles).values({
        id: randomUUID(),
        supabaseUserId: reviewerUserId,
        email: REVIEWER_EMAIL,
        firstName: "PlayaOS",
        lastName: "Reviewer",
        playaName: "Reviewer",
        referralCode: referralCode(),
        orgId: org.id,
        role: "super_admin",
        status: "active",
        yearJoined: YEAR,
        isTestAccount: true,
      });

      await tx.insert(profiles).values(
        MEMBERS.map((m) => ({
          id: randomUUID(),
          email: reviewerDemoMemberEmail(m.firstName, m.lastName),
          firstName: m.firstName,
          lastName: m.lastName,
          playaName: m.playaName,
          referralCode: referralCode(),
          orgId: org.id,
          role: m.role,
          status: "active",
          yearJoined: m.yearJoined,
          isTestAccount: true,
        })),
      );

      const typeNames = [...new Set(SHIFTS.map((s) => s.type))];
      const insertedTypes = await tx
        .insert(shiftTypes)
        .values(typeNames.map((name) => ({ orgId: org.id, name })))
        .returning({ id: shiftTypes.id, name: shiftTypes.name });
      const typeIdByName = new Map(insertedTypes.map((t) => [t.name, t.id]));

      await tx.insert(shifts).values(
        SHIFTS.map((s) => {
          const shiftTypeId = typeIdByName.get(s.type);
          if (!shiftTypeId) throw new Error(`No shift type row for "${s.type}"`);
          return {
            orgId: org.id,
            shiftTypeId,
            shiftDate: s.date,
            // Derived from the shift's own date, never the server clock — the seeded dates are
            // next August, so `new Date().getFullYear()` would file them under the wrong year.
            year: shiftYearFromIsoDate(s.date),
            startTime: s.start,
            endTime: s.end,
            maxSlots: s.maxSlots,
            isPublished: true,
          };
        }),
      );

      // P5 needs something pending to approve. The applicant is a profile in the applicant
      // role plus the application row that references it.
      const applicantProfileId = randomUUID();
      await tx.insert(profiles).values({
        id: applicantProfileId,
        email: reviewerDemoMemberEmail(APPLICANT.firstName, APPLICANT.lastName),
        firstName: APPLICANT.firstName,
        lastName: APPLICANT.lastName,
        playaName: APPLICANT.playaName,
        referralCode: referralCode(),
        orgId: org.id,
        role: "applicant",
        // Must be "pending", not "registered". Approving an application mirrors the transition onto
        // the profile, and `isValidProfileTransition("registered", "approved")` is false —
        // registered may only go to pending. Seeded as registered, P5 (the two-step approval, the
        // case this camp exists for) would fail for the reviewer.
        status: REVIEWER_DEMO_APPLICANT_PROFILE_STATUS,
        isTestAccount: true,
      });
      await tx.insert(applications).values({
        orgId: org.id,
        userId: applicantProfileId,
        year: YEAR,
        status: "pending",
        whyJoin: "Synthetic application seeded for app-directory review. Not a real applicant.",
        burningManBefore: true,
        agreesToPrinciples: true,
      });

      out(`org        ${org.id} (${ORG_SLUG})`);
    });
  } catch (err) {
    // The auth user lives outside the transaction, so a DB rollback would otherwise strand it and
    // make a re-run fail on the duplicate-email check. If the compensation itself fails, say so
    // loudly rather than swallowing it — a silently orphaned auth user is exactly the state that
    // makes the next run's failure unexplainable.
    try {
      const { error } = await supabase.auth.admin.deleteUser(reviewerUserId);
      if (error) throw new Error(error.message);
    } catch (cleanupErr) {
      process.stderr.write(
        `Provisioning failed AND the auth user could not be removed. Delete ${REVIEWER_EMAIL} ` +
          `(${reviewerUserId}) by hand before re-running.\nCleanup error: ${String(cleanupErr)}\n`,
      );
    }
    throw err;
  }

  out();
  out("Reviewer demo camp provisioned.");
  out(`  camp       ${ORG_NAME} (${ORG_SLUG})`);
  out(`  members    ${MEMBERS.length} synthetic + 1 reviewer super_admin`);
  out(`  shifts     ${SHIFTS.length} across ${new Set(SHIFTS.map((s) => s.type)).size} types`);
  out(`  pending    1 application (${APPLICANT.firstName} ${APPLICANT.lastName})`);
  out();
  out(`  email      ${REVIEWER_EMAIL}`);

  // The password is a super_admin credential, so it is printed only when a human is watching.
  // Anywhere stdout is captured — CI logs, shell history, a pasted terminal buffer — an
  // unconditional print turns one command into a durable credential leak. Redirecting to a file
  // is the ordinary way to run a seed script, which is exactly when this matters.
  if (shouldPrintSeedPassword(process.stdout.isTTY, process.env.PLAYAOS_PRINT_SEED_PASSWORD)) {
    out(`  password   ${password}`);
    out();
    out("Password is shown once and not stored. Record it now.");
  } else {
    out("  password   <suppressed: stdout is not a terminal>");
    out();
    out(
      "The password was NOT printed because output is being captured. Re-run interactively, set\n" +
        "PLAYAOS_PRINT_SEED_PASSWORD=1 to print anyway, or reset it from the Supabase dashboard\n" +
        "(Authentication → Users). The account exists either way.",
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
    process.exit(1);
  });
