/**
 * Guards PLA-1049 at the source module.
 *
 * `/privacy` and `/terms` import these constants directly. The page-level tests in
 * `src/app/(app)/(public)/legal-pages.test.tsx` assert rendered copy; this file pins the
 * stronger property — legal identity is fixed and cannot be overridden by camp env.
 *
 * The env case re-imports under `vi.resetModules()` rather than relying on the static import at
 * the top. A module's bindings are evaluated once, at first import, so poisoning `process.env` in
 * a `beforeEach` that runs *after* that happens proves nothing: the assertion would pass even if
 * `company.ts` regressed to `process.env.NEXT_PUBLIC_CAMP_NAME ?? "…"`, because the regressed code
 * would never have re-run. Setting env first and forcing a fresh evaluation is what makes the
 * check load-bearing. (Verified by mutation — see the note on that test.)
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { COMPANY_LEGAL_NAME, PRODUCT_NAME } from "./company";

const CAMP_ENV_KEYS = ["NEXT_PUBLIC_CAMP_NAME", "NEXT_PUBLIC_ORG_NAME", "NEXT_PUBLIC_CAMP_SHORT_NAME"] as const;

describe("company legal identity (PLA-1049)", () => {
  it("names the operating company as a fixed legal entity", () => {
    expect(COMPANY_LEGAL_NAME).toBe("Feeling Mindful Labs LLC");
  });

  it("names the product separately from the legal entity", () => {
    expect(PRODUCT_NAME).toBe("PlayaOS");
    expect(PRODUCT_NAME).not.toBe(COMPANY_LEGAL_NAME);
  });

  describe("with camp branding env set before the module is evaluated", () => {
    const saved: Record<string, string | undefined> = {};

    afterEach(() => {
      for (const key of CAMP_ENV_KEYS) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    });

    it("ignores camp branding env entirely", async () => {
      for (const key of CAMP_ENV_KEYS) {
        saved[key] = process.env[key];
        process.env[key] = "Poison Camp Branding";
      }

      // Only here, and only once: a fresh evaluation is the whole point of this case, but
      // resetModules is expensive enough that the two cheap assertions above deliberately reuse
      // the static import.
      vi.resetModules();
      const fresh = await import("./company");

      // Mutating company.ts to read NEXT_PUBLIC_CAMP_NAME makes both of these fail.
      expect(fresh.COMPANY_LEGAL_NAME).toBe("Feeling Mindful Labs LLC");
      expect(fresh.PRODUCT_NAME).toBe("PlayaOS");
      expect(fresh.COMPANY_LEGAL_NAME).not.toMatch(/Poison|Camp Branding/i);
      expect(fresh.PRODUCT_NAME).not.toMatch(/Poison|Camp Branding/i);
    });
  });
});
