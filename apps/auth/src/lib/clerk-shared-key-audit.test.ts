import { describe, expect, it } from "vitest";

import {
  auditClerkSharedKeyEnv,
  authRedirectLoopLogMessage,
  CLERK_SHARED_KEY_VERCEL_PROJECTS,
  isAuthRedirectLoop,
} from "./clerk-shared-key-audit";
import { LOOP_MAX, LOOP_WINDOW_MS } from "./loop-counter";

describe("clerk-shared-key-audit", () => {
  describe("auditClerkSharedKeyEnv", () => {
    it("passes when both Clerk keys are present", () => {
      const result = auditClerkSharedKeyEnv({
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_abc",
        CLERK_SECRET_KEY: "sk_test_xyz",
      });
      expect(result.ok).toBe(true);
      expect(result.missing).toEqual([]);
      expect(result.warnings).toEqual([]);
    });

    it("reports missing keys", () => {
      const result = auditClerkSharedKeyEnv({});
      expect(result.ok).toBe(false);
      expect(result.missing).toEqual(["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "CLERK_SECRET_KEY"]);
    });

    it("warns on unexpected key prefixes", () => {
      const result = auditClerkSharedKeyEnv({
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "not-a-pk",
        CLERK_SECRET_KEY: "not-a-sk",
      });
      expect(result.ok).toBe(true);
      expect(result.warnings).toHaveLength(2);
    });
  });

  describe("isAuthRedirectLoop", () => {
    it("does not trip at LOOP_MAX", () => {
      expect(isAuthRedirectLoop(LOOP_MAX)).toBe(false);
    });

    it("trips above LOOP_MAX (matches loop-counter third bump)", () => {
      expect(isAuthRedirectLoop(LOOP_MAX + 1)).toBe(true);
    });
  });

  describe("authRedirectLoopLogMessage", () => {
    it("names all Vercel projects that must share Clerk keys", () => {
      const message = authRedirectLoopLogMessage({
        baseDomain: "preview.playaos.local",
        bounceCount: 3,
        target: "https://camp.playaos.app/member/dashboard",
        windowMs: LOOP_WINDOW_MS,
      });
      for (const project of CLERK_SHARED_KEY_VERCEL_PROJECTS) {
        expect(message).toContain(project);
      }
      expect(message).toContain("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY");
      expect(message).toContain("preview.playaos.local");
    });
  });
});
