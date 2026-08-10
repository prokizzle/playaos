/**
 * Pins the workspace-source resolution added in PLA-1047.
 *
 * Without it, a bare `@playa-os/db/plans` resolves through the package `exports` field to
 * `dist/plans.js`, so a test that edits `packages/db/src/plans.ts` validates the PREVIOUS build and
 * passes. That is not a hypothetical: mutating `maxBroadcasts` produced zero failures (PLA-1045),
 * and a protocol assertion failed against a `packages/mcp/dist` that predated a merged fix
 * (PLA-1042).
 *
 * Identity is the assertion that actually catches the regression. Comparing *values* would pass
 * whenever `dist` happens to be current — which is most of the time, and always in CI, where
 * `pnpm build:packages` runs first. Two module instances are two objects; one is one.
 */

import { PLANS } from "@playa-os/db";
import { PLANS as plansSubpath } from "@playa-os/db/plans";
import { profiles } from "@playa-os/db/schema";
import { describe, expect, it } from "vitest";

import { PLANS as srcPlans } from "../../packages/db/src/plans";
import { profiles as srcProfiles } from "../../packages/db/src/schema/schema";

describe("vitest resolves workspace packages to source", () => {
  it("resolves a package root export to src, not dist", () => {
    // `.` -> src/index.ts (re-exports PLANS from ./plans). Uses PLANS rather than the module
    // namespace because a namespace object is rebuilt per import site even for one underlying module.
    expect(PLANS).toBe(srcPlans);
  });

  it("resolves a named subpath export to src, not dist", () => {
    // `@playa-os/db/plans` -> src/plans.ts — same binding as the root re-export when both hit src.
    expect(plansSubpath).toBe(srcPlans);
  });

  it("resolves a subpath whose target is not an index file", () => {
    // `@playa-os/db/schema` maps to src/schema/schema.ts — there is no src/schema/index.ts, which
    // is why a directory alias cannot express this and the mapping is derived from `exports`.
    expect(profiles).toBe(srcProfiles);
  });
});
