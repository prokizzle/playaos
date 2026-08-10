import type { ProfileStatus } from "@playa-os/portal-data/contracts/profile-status";
import { isValidProfileTransition } from "@playa-os/portal-data/contracts/profile-status";

/** Stable slug for the ChatGPT app-directory reviewer demo camp (PLA-1044). */
export const REVIEWER_DEMO_ORG_SLUG = "demo-camp-ember";

/**
 * Profile status for the synthetic applicant P5 approves. Must be `pending`, not `registered`:
 * approving an application mirrors onto the profile, and `registered → approved` is invalid.
 */
export const REVIEWER_DEMO_APPLICANT_PROFILE_STATUS = "pending" satisfies ProfileStatus;

/** Slug-scoped email so the roster reads plausibly without colliding with a deliverable address. */
export function reviewerDemoMemberEmail(first: string, last: string, orgSlug: string = REVIEWER_DEMO_ORG_SLUG): string {
  return `${first.toLowerCase()}.${last.toLowerCase()}@${orgSlug}.invalid`;
}

/**
 * Derive the shift `year` column from the ISO date string, never from the server clock.
 */
export function shiftYearFromIsoDate(isoDate: string): number {
  return Number(isoDate.slice(0, 4));
}

/** Whether the seed script may print the generated super_admin password to stdout. */
export function shouldPrintSeedPassword(isTTY: boolean, printSeedPasswordEnv: string | undefined): boolean {
  return isTTY || printSeedPasswordEnv === "1";
}

/** Load-bearing invariant for reviewer case P5 (two-step application approval). */
export function applicantProfileStatusAllowsApproval(status: ProfileStatus): boolean {
  return isValidProfileTransition(status, "approved");
}

/** Auth user exists but demo org does not — the teardown step-3 mistake this script documents. */
export function isOrphanedReviewerAuthUser(hasDemoOrg: boolean, isDuplicateSupabaseUser: boolean): boolean {
  return !hasDemoOrg && isDuplicateSupabaseUser;
}
