/**
 * Regression guards for scripts/seed-reviewer-demo.ts (PLA-1044).
 *
 * The seed script is not run in CI; these tests pin the invariants that broke in review
 * (applicant seeded as `registered`, which made P5 fail) and the privacy-sensitive output
 * gating for super_admin credentials.
 */
import { describe, expect, it } from "vitest";

import {
  applicantProfileStatusAllowsApproval,
  isOrphanedReviewerAuthUser,
  REVIEWER_DEMO_APPLICANT_PROFILE_STATUS,
  REVIEWER_DEMO_ORG_SLUG,
  reviewerDemoMemberEmail,
  shiftYearFromIsoDate,
  shouldPrintSeedPassword,
} from "./seed-reviewer-demo.lib";

describe("reviewer demo seed invariants (PLA-1044)", () => {
  it("uses the expected demo org slug", () => {
    expect(REVIEWER_DEMO_ORG_SLUG).toBe("demo-camp-ember");
  });

  it("seeds the applicant as pending so application approval can reach approved", () => {
    expect(REVIEWER_DEMO_APPLICANT_PROFILE_STATUS).toBe("pending");
    expect(applicantProfileStatusAllowsApproval(REVIEWER_DEMO_APPLICANT_PROFILE_STATUS)).toBe(true);
    // The bug that broke P5 for directory reviewers.
    expect(applicantProfileStatusAllowsApproval("registered")).toBe(false);
  });

  it("builds member emails under the demo slug with a non-deliverable domain", () => {
    expect(reviewerDemoMemberEmail("Priya", "Raghunathan")).toBe(`priya.raghunathan@${REVIEWER_DEMO_ORG_SLUG}.invalid`);
  });

  it("derives shift year from the date string, not the server clock", () => {
    expect(shiftYearFromIsoDate("2026-08-30")).toBe(2026);
    expect(shiftYearFromIsoDate("2027-01-01")).toBe(2027);
  });

  describe("shouldPrintSeedPassword", () => {
    it("prints when stdout is a TTY", () => {
      expect(shouldPrintSeedPassword(true, undefined)).toBe(true);
    });

    it("prints when PLAYAOS_PRINT_SEED_PASSWORD=1", () => {
      expect(shouldPrintSeedPassword(false, "1")).toBe(true);
    });

    it("suppresses when output is captured and opt-in is unset", () => {
      expect(shouldPrintSeedPassword(false, undefined)).toBe(false);
      expect(shouldPrintSeedPassword(false, "0")).toBe(false);
    });
  });

  describe("isOrphanedReviewerAuthUser", () => {
    it("flags duplicate auth with no org as the documented teardown mistake", () => {
      expect(isOrphanedReviewerAuthUser(false, true)).toBe(true);
      expect(isOrphanedReviewerAuthUser(true, true)).toBe(false);
      expect(isOrphanedReviewerAuthUser(false, false)).toBe(false);
    });
  });
});
