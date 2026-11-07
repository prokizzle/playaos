import { SHIRT_SIZE_RANK } from "@playa-os/portal-data/queries/shirt-size-rank";
import { PROFILE_SHIRT_SIZES } from "@playaos/ui";
import { describe, expect, it } from "vitest";

// portal-data cannot depend on @playaos/ui, and the portal may not import headless @playaos/ui
// (apps/portal/src/test/ui-kit-layering.test.ts), so the copy is pinned from the repo root, which depends on both.
describe("SHIRT_SIZE_RANK", () => {
  it("matches the profile shirt sizes members can pick", () => {
    expect(SHIRT_SIZE_RANK).toEqual(PROFILE_SHIRT_SIZES);
  });
});
