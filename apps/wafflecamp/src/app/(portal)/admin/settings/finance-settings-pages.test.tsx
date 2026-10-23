import { beforeEach, describe, expect, it, vi } from "vitest";

const { currentMember, hasAdminRole, campSettings, redirect } = vi.hoisted(() => ({
  currentMember: vi.fn(),
  hasAdminRole: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
  campSettings: {
    admin: vi.fn(),
    widgets: vi.fn(),
    catalog: vi.fn(),
  },
}));

vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/auth/roles", () => ({ hasAdminRole }));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: vi.fn().mockResolvedValue("member-token") }));
vi.mock("@/lib/playaos/client", () => ({
  getPlayaos: () => ({ session: { getCurrentMember: currentMember }, campSettings }),
}));
vi.mock("./fees/actions", () => ({ updateFeeTier: vi.fn() }));
vi.mock("./givebutter-widgets/actions", () => ({
  upsertWidget: vi.fn(),
  toggleWidget: vi.fn(),
  deleteWidget: vi.fn(),
}));
vi.mock("./givebutter/actions", () => ({ runCatalogSync: vi.fn(), setActiveTier: vi.fn() }));
vi.mock("./givebutter/sync-button", () => ({ SyncButton: () => null }));
vi.mock("./givebutter/tier-picker", () => ({ TierPicker: () => null }));

import FeesPage from "./fees/page";
import GivebutterPage from "./givebutter/page";
import GivebutterWidgetsPage from "./givebutter-widgets/page";

const PAGES = [
  ["fees", FeesPage, campSettings.admin],
  ["givebutter-widgets", GivebutterWidgetsPage, campSettings.widgets],
  ["givebutter", GivebutterPage, campSettings.catalog],
] as const;

const FINANCE_MEMBER = { role: "member", adminRoles: ["finance"], isDeveloper: false };
const DEVELOPER = { role: "member", adminRoles: [], isDeveloper: true };
const PLAIN_MEMBER = { role: "member", adminRoles: [], isDeveloper: false };

describe("finance-scoped settings pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    campSettings.admin.mockResolvedValue({ year: 2026, feeTiers: [] });
    campSettings.widgets.mockResolvedValue({ widgets: [] });
    campSettings.catalog.mockResolvedValue({ campaigns: [], items: [], activeTier: null });
  });

  describe.each(PAGES)("%s", (_name, Page, load) => {
    it.each([
      ["finance sub-role member", FINANCE_MEMBER],
      ["developer", DEVELOPER],
    ])("loads for a %s", async (_label, member) => {
      hasAdminRole.mockResolvedValue(true);
      currentMember.mockResolvedValue(member);

      await expect(Page()).resolves.toBeTruthy();

      expect(hasAdminRole).toHaveBeenCalledWith("finance");
      expect(load).toHaveBeenCalled();
    });

    it("redirects a plain member without loading data", async () => {
      hasAdminRole.mockResolvedValue(false);
      currentMember.mockResolvedValue(PLAIN_MEMBER);

      await expect(Page()).rejects.toThrow("NEXT_REDIRECT:/admin");

      expect(load).not.toHaveBeenCalled();
    });

    it("rejects a plain member at the facade guard even if the role check passes", async () => {
      hasAdminRole.mockResolvedValue(true);
      currentMember.mockResolvedValue(PLAIN_MEMBER);

      await expect(Page()).rejects.toMatchObject({ code: "FORBIDDEN" });

      expect(load).not.toHaveBeenCalled();
    });
  });
});
