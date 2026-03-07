import { describe, expect, it } from "vitest";

import { getOnboardingItems } from "./progress";

describe("getOnboardingItems", () => {
  it("returns items filtered by preset for theme_camp", () => {
    const items = getOnboardingItems("theme_camp");
    const ids = items.map((i) => i.id);
    expect(ids).toContain("invite_team");
    expect(ids).toContain("setup_fees");
    expect(ids).toContain("connect_givebutter");
    expect(ids).toContain("create_shifts");
    expect(ids).toContain("add_document");
    expect(ids).toContain("open_applications");
    expect(ids).toContain("connect_google");
  });

  it("excludes shift items for membership preset", () => {
    const items = getOnboardingItems("membership");
    const ids = items.map((i) => i.id);
    expect(ids).not.toContain("create_shifts");
    expect(ids).toContain("setup_fees");
  });

  it("excludes fee items for operations preset", () => {
    const items = getOnboardingItems("operations");
    const ids = items.map((i) => i.id);
    expect(ids).not.toContain("setup_fees");
    expect(ids).not.toContain("connect_givebutter");
    expect(ids).toContain("create_shifts");
  });

  it("excludes document and shift items for lite preset", () => {
    const items = getOnboardingItems("lite");
    const ids = items.map((i) => i.id);
    expect(ids).not.toContain("create_shifts");
    expect(ids).not.toContain("add_document");
    expect(ids).toContain("setup_fees");
  });
});
