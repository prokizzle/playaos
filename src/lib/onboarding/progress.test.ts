import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindFirst, mockLogError } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockLogError: vi.fn(),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      organizations: { findFirst: mockFindFirst },
    },
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: 0 }]),
      }),
    }),
  },
}));

vi.mock("@/lib/drizzle/schema/schema", () => ({
  organizations: Symbol("organizations"),
  profiles: Symbol("profiles"),
  feeTiers: Symbol("feeTiers"),
  givebutterWidgets: Symbol("givebutterWidgets"),
  shiftTypes: Symbol("shiftTypes"),
  documents: Symbol("documents"),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: (...args: unknown[]) => mockLogError(...args),
}));

import { getOnboardingItems, getOnboardingProgress } from "./progress";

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

describe("getOnboardingProgress", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns dismissed:true when org is not found", async () => {
    mockFindFirst.mockResolvedValue(undefined);

    const result = await getOnboardingProgress("org-missing");

    expect(result).toEqual({ items: [], allComplete: false, dismissed: true });
    expect(mockLogError).toHaveBeenCalledOnce();
    expect(mockLogError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "getOnboardingProgress" }),
    );
  });
});
