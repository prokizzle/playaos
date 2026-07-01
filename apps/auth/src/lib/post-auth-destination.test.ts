// @vitest-environment node

import { describe, expect, it } from "vitest";

import { resolveDirectLoginDestination } from "./post-auth-destination";

// Universal-home routing (M6.2): every neutral login resolves to the public
// dashboard regardless of camp memberships, so there's no DB lookup to mock.
describe("resolveDirectLoginDestination", () => {
  it("routes every neutral login to the dashboard", async () => {
    await expect(resolveDirectLoginDestination("user-1")).resolves.toEqual({ type: "dashboard" });
  });
});
