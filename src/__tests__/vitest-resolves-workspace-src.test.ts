/**
 * Pins the workspace-source resolution added in PLA-1047.
 *
 * Without it, a bare `@playa-os/db/profile-status` resolves through the package `exports` field to
 * `dist/profile-status.js`, so a test that edits `packages/db/src/profile-status.ts` validates the
 * PREVIOUS build and passes. That is not a hypothetical: mutating a value in the since-deleted plan
 * catalog produced zero failures (PLA-1045),
 * and a protocol assertion failed against a `packages/mcp/dist` that predated a merged fix
 * (PLA-1042).
 *
 * Identity is the assertion that actually catches the regression. Comparing *values* would pass
 * whenever `dist` happens to be current — which is most of the time, and always in CI, where
 * `pnpm build:packages` runs first. Two module instances are two objects; one is one.
 */

import { ACTIVE_PROFILE_STATUSES } from "@playa-os/db";
import { ACTIVE_PROFILE_STATUSES as statusesSubpath } from "@playa-os/db/profile-status";
import { profiles } from "@playa-os/db/schema";
import { describe, expect, it } from "vitest";

import { ACTIVE_PROFILE_STATUSES as srcStatuses } from "../../packages/db/src/profile-status";
import { profiles as srcProfiles } from "../../packages/db/src/schema/schema";

describe("vitest resolves workspace packages to source", () => {
  it("resolves a package root export to src, not dist", () => {
    // `.` -> src/index.ts (re-exports ACTIVE_PROFILE_STATUSES from ./profile-status). Uses a binding
    // rather than the module namespace because a namespace object is rebuilt per import site even
    // for one underlying module.
    expect(ACTIVE_PROFILE_STATUSES).toBe(srcStatuses);
  });

  it("resolves a named subpath export to src, not dist", () => {
    // `@playa-os/db/profile-status` -> src/profile-status.ts — same binding as the root re-export
    // when both hit src.
    expect(statusesSubpath).toBe(srcStatuses);
  });

  it("resolves a subpath whose target is not an index file", () => {
    // `@playa-os/db/schema` maps to src/schema/schema.ts — there is no src/schema/index.ts, which
    // is why a directory alias cannot express this and the mapping is derived from `exports`.
    expect(profiles).toBe(srcProfiles);
  });
});
