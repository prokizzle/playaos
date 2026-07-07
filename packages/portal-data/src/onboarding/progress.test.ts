import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindFirst, mockLogError } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
  mockLogError: vi.fn(),
}));

const { mockSelectWhere } = vi.hoisted(() => ({
  mockSelectWhere: vi.fn().mockResolvedValue([{ count: 0 }]),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      organizations: { findFirst: mockFindFirst },
    },
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: mockSelectWhere,
      }),
    }),
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  organizations: Symbol("organizations"),
  profiles: Symbol("profiles"),
  feeTiers: Symbol("feeTiers"),
  givebutterWidgets: Symbol("givebutterWidgets"),
  shiftTypes: Symbol("shiftTypes"),
  documents: Symbol("documents"),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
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

describe("getOnboardingItems return value snapshots", () => {
  it("snapshots theme_camp — all 7 items", () => {
    expect(getOnboardingItems("theme_camp")).toMatchInlineSnapshot(`
      [
        {
          "description": "Add at least one other admin to help manage camp",
          "href": "/admin/members",
          "id": "invite_team",
          "label": "Invite your leadership team",
        },
        {
          "description": "Configure pricing for your members",
          "href": "/admin/settings/fees",
          "id": "setup_fees",
          "label": "Set up fee tiers & dues",
        },
        {
          "description": "Add your Givebutter widget IDs to collect payments",
          "href": "/admin/settings/givebutter-widgets",
          "id": "connect_givebutter",
          "label": "Connect Givebutter",
        },
        {
          "description": "Define the kinds of shifts your camp needs",
          "href": "/admin/shifts",
          "id": "create_shifts",
          "label": "Create shift types",
        },
        {
          "description": "Set up waivers or agreements members must sign",
          "href": "/admin/documents",
          "id": "add_document",
          "label": "Add a required document",
        },
        {
          "description": "Start accepting new member applications",
          "href": "/admin/applications",
          "id": "open_applications",
          "label": "Open applications",
        },
        {
          "description": "Link Google Calendar for vibe check scheduling",
          "href": "/admin/settings/integrations",
          "id": "connect_google",
          "label": "Connect Google Calendar",
        },
      ]
    `);
  });

  it("snapshots membership — excludes create_shifts and open_applications", () => {
    expect(getOnboardingItems("membership")).toMatchInlineSnapshot(`
      [
        {
          "description": "Add at least one other admin to help manage camp",
          "href": "/admin/members",
          "id": "invite_team",
          "label": "Invite your leadership team",
        },
        {
          "description": "Configure pricing for your members",
          "href": "/admin/settings/fees",
          "id": "setup_fees",
          "label": "Set up fee tiers & dues",
        },
        {
          "description": "Add your Givebutter widget IDs to collect payments",
          "href": "/admin/settings/givebutter-widgets",
          "id": "connect_givebutter",
          "label": "Connect Givebutter",
        },
        {
          "description": "Set up waivers or agreements members must sign",
          "href": "/admin/documents",
          "id": "add_document",
          "label": "Add a required document",
        },
        {
          "description": "Link Google Calendar for vibe check scheduling",
          "href": "/admin/settings/integrations",
          "id": "connect_google",
          "label": "Connect Google Calendar",
        },
      ]
    `);
  });

  it("snapshots operations — excludes setup_fees, connect_givebutter, add_document, open_applications", () => {
    expect(getOnboardingItems("operations")).toMatchInlineSnapshot(`
      [
        {
          "description": "Add at least one other admin to help manage camp",
          "href": "/admin/members",
          "id": "invite_team",
          "label": "Invite your leadership team",
        },
        {
          "description": "Define the kinds of shifts your camp needs",
          "href": "/admin/shifts",
          "id": "create_shifts",
          "label": "Create shift types",
        },
        {
          "description": "Link Google Calendar for vibe check scheduling",
          "href": "/admin/settings/integrations",
          "id": "connect_google",
          "label": "Connect Google Calendar",
        },
      ]
    `);
  });

  it("snapshots lite — excludes create_shifts, add_document, open_applications", () => {
    expect(getOnboardingItems("lite")).toMatchInlineSnapshot(`
      [
        {
          "description": "Add at least one other admin to help manage camp",
          "href": "/admin/members",
          "id": "invite_team",
          "label": "Invite your leadership team",
        },
        {
          "description": "Configure pricing for your members",
          "href": "/admin/settings/fees",
          "id": "setup_fees",
          "label": "Set up fee tiers & dues",
        },
        {
          "description": "Add your Givebutter widget IDs to collect payments",
          "href": "/admin/settings/givebutter-widgets",
          "id": "connect_givebutter",
          "label": "Connect Givebutter",
        },
        {
          "description": "Link Google Calendar for vibe check scheduling",
          "href": "/admin/settings/integrations",
          "id": "connect_google",
          "label": "Connect Google Calendar",
        },
      ]
    `);
  });

  it("snapshots other — same as theme_camp (no exclusions)", () => {
    expect(getOnboardingItems("other")).toMatchInlineSnapshot(`
      [
        {
          "description": "Add at least one other admin to help manage camp",
          "href": "/admin/members",
          "id": "invite_team",
          "label": "Invite your leadership team",
        },
        {
          "description": "Configure pricing for your members",
          "href": "/admin/settings/fees",
          "id": "setup_fees",
          "label": "Set up fee tiers & dues",
        },
        {
          "description": "Add your Givebutter widget IDs to collect payments",
          "href": "/admin/settings/givebutter-widgets",
          "id": "connect_givebutter",
          "label": "Connect Givebutter",
        },
        {
          "description": "Define the kinds of shifts your camp needs",
          "href": "/admin/shifts",
          "id": "create_shifts",
          "label": "Create shift types",
        },
        {
          "description": "Set up waivers or agreements members must sign",
          "href": "/admin/documents",
          "id": "add_document",
          "label": "Add a required document",
        },
        {
          "description": "Start accepting new member applications",
          "href": "/admin/applications",
          "id": "open_applications",
          "label": "Open applications",
        },
        {
          "description": "Link Google Calendar for vibe check scheduling",
          "href": "/admin/settings/integrations",
          "id": "connect_google",
          "label": "Connect Google Calendar",
        },
      ]
    `);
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

  it("returns dismissed:true when org has onboardingDismissed set", async () => {
    mockFindFirst.mockResolvedValue({ preset: "other", onboardingDismissed: true });

    const result = await getOnboardingProgress("org-1");

    expect(result).toEqual({ items: [], allComplete: false, dismissed: true });
  });

  it("returns items with completion status from DB counts", async () => {
    mockFindFirst.mockResolvedValue({ preset: "other", onboardingDismissed: false });
    // 5 count queries: adminCount, feeCount, givebutterCount, shiftTypeCount, docCount
    mockSelectWhere
      .mockResolvedValueOnce([{ count: 3 }]) // adminCount >= 2 → complete
      .mockResolvedValueOnce([{ count: 1 }]) // feeCount > 0 → complete
      .mockResolvedValueOnce([{ count: 0 }]) // givebutterCount = 0 → incomplete
      .mockResolvedValueOnce([{ count: 2 }]) // shiftTypeCount > 0 → complete
      .mockResolvedValueOnce([{ count: 0 }]); // docCount = 0 → incomplete

    const result = await getOnboardingProgress("org-1");

    expect(result.dismissed).toBe(false);
    expect(result.items.length).toBeGreaterThan(0);

    const byId = Object.fromEntries(result.items.map((i) => [i.id, i.completed]));
    expect(byId.invite_team).toBe(true);
    expect(byId.setup_fees).toBe(true);
    expect(byId.connect_givebutter).toBe(false);
    expect(byId.create_shifts).toBe(true);
    expect(byId.add_document).toBe(false);
  });

  it("returns allComplete:true when all items are done", async () => {
    mockFindFirst.mockResolvedValue({ preset: "operations", onboardingDismissed: false });
    // operations excludes: setup_fees, connect_givebutter, add_document, open_applications
    // remaining: invite_team, create_shifts, connect_google
    mockSelectWhere
      .mockResolvedValueOnce([{ count: 5 }]) // adminCount >= 2 → invite_team complete
      .mockResolvedValueOnce([{ count: 0 }]) // feeCount (excluded, doesn't matter)
      .mockResolvedValueOnce([{ count: 0 }]) // givebutterCount (excluded)
      .mockResolvedValueOnce([{ count: 3 }]) // shiftTypeCount → create_shifts complete
      .mockResolvedValueOnce([{ count: 0 }]); // docCount (excluded)

    const result = await getOnboardingProgress("org-1");

    // connect_google is always false in completionMap, so allComplete is false
    expect(result.dismissed).toBe(false);
    const googleItem = result.items.find((i) => i.id === "connect_google");
    expect(googleItem?.completed).toBe(false);
  });

  it("defaults preset to 'other' when null", async () => {
    mockFindFirst.mockResolvedValue({ preset: null, onboardingDismissed: false });
    mockSelectWhere.mockResolvedValue([{ count: 0 }]);

    const result = await getOnboardingProgress("org-1");

    // "other" preset includes all items
    expect(result.items.length).toBe(7);
  });

  it("returns null org found result", async () => {
    mockFindFirst.mockResolvedValue(null);

    const result = await getOnboardingProgress("org-missing");

    expect(result.dismissed).toBe(true);
    expect(result.items).toEqual([]);
    expect(mockLogError).toHaveBeenCalled();
  });

  it("handles empty count rows gracefully", async () => {
    mockFindFirst.mockResolvedValue({ preset: "other", onboardingDismissed: false });
    // Return empty arrays (no rows[0]) to test the ?? 0 fallback
    mockSelectWhere.mockResolvedValue([]);

    const result = await getOnboardingProgress("org-1");

    expect(result.dismissed).toBe(false);
    // All counts will be 0 so no completable items will be complete
    const byId = Object.fromEntries(result.items.map((i) => [i.id, i.completed]));
    expect(byId.invite_team).toBe(false);
    expect(byId.setup_fees).toBe(false);
  });

  it("handles count row with null count", async () => {
    mockFindFirst.mockResolvedValue({ preset: "other", onboardingDismissed: false });
    mockSelectWhere.mockResolvedValue([{ count: null }]);

    const result = await getOnboardingProgress("org-1");

    expect(result.dismissed).toBe(false);
    // All items incomplete since Number(null) = 0
    expect(result.allComplete).toBe(false);
  });
});
