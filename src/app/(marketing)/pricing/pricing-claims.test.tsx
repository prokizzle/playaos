import type { ReactElement } from "react";

import { PLANS } from "@playa-os/db";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import AboutPage from "../about/page";
import PricingPage from "./page";

/**
 * Couples the public pricing claims to `PLANS` (PLA-1045).
 *
 * The page advertised a 25-member cap and a paid "Growing camps" tier for roughly three months
 * after #1424 made the product free. Nothing read `PLANS`, so nothing noticed — meanwhile the
 * signed-in billing page told the same user "Every PlayaOS feature is included at no cost".
 *
 * These assert the direction that actually matters: the marketing site must not promise a
 * limit or a price the code does not implement. If a real paid tier is introduced, these fail
 * and force the copy and the gates to land together.
 *
 * NOTE: `@playa-os/db` resolves to its BUILT `dist`, so editing `packages/db/src/plans.ts`
 * without running `pnpm build:packages` leaves these assertions checking the previous build.
 * CI is unaffected (the Unit Tests job builds first); locally it means a change to PLANS
 * appears to pass until you rebuild. Tracked repo-wide in PLA-1047.
 */

const text = (ui: ReactElement) => (render(ui).container.textContent ?? "").replace(/\s+/g, " ");

describe("PLANS is the source of truth", () => {
  it("has no priced tier", () => {
    // The premise of every assertion below. If this fails, the product gained a paid tier and
    // the copy needs a deliberate rewrite rather than a patch.
    for (const plan of Object.values(PLANS)) {
      expect(plan.priceMonthly, `${plan.id} priceMonthly`).toBe(0);
      expect(plan.priceAnnual, `${plan.id} priceAnnual`).toBe(0);
    }
  });

  it("caps nothing", () => {
    for (const plan of Object.values(PLANS)) {
      expect(plan.maxMembers, `${plan.id} maxMembers`).toBe(Number.POSITIVE_INFINITY);
      expect(plan.maxAdmins, `${plan.id} maxAdmins`).toBe(Number.POSITIVE_INFINITY);
      expect(plan.maxCamps, `${plan.id} maxCamps`).toBe(Number.POSITIVE_INFINITY);
      expect(plan.maxBroadcasts, `${plan.id} maxBroadcasts`).toBe(Number.POSITIVE_INFINITY);
    }
  });

  it("gates no feature between tiers", () => {
    // The two-card layout implied dues, kitchen ops and custom domains were paid upgrades.
    // Every tier carries identical flags, so that split was fiction rather than a stale price.
    const flags = Object.values(PLANS).map((p) => `${p.memberPortal}/${p.customDomain}/${p.campScopedMarketplace}`);
    expect(new Set(flags).size, "tiers differ in features").toBe(1);
  });
});

describe("/pricing", () => {
  it("advertises no member cap", () => {
    const body = text(<PricingPage />);
    expect(body).not.toMatch(/up to \d+ members/i);
    expect(body).not.toMatch(/past \d+ people/i);
  });

  it("does not imply a paid tier exists", () => {
    const body = text(<PricingPage />);
    // "fairly priced as you grow", "grow when you need to" and a second pricing card all told
    // visitors there was something to upgrade to. There is not.
    expect(body).not.toMatch(/fairly priced|priced as you grow|upgrade to|per month|\$\d/i);
  });

  it("says plainly that it is free", () => {
    expect(text(<PricingPage />)).toMatch(/free/i);
  });
});

describe("/about", () => {
  it("does not promise pricing that does not exist", () => {
    const body = text(<AboutPage />);
    expect(body).not.toMatch(/fairly priced|priced as you grow|free for small camps/i);
  });
});
