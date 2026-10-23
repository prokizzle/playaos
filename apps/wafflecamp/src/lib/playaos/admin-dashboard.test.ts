import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  member: vi.fn(),
  token: vi.fn(),
  org: vi.fn(),
  dashboard: vi.fn(),
  withMember: vi.fn(),
  client: vi.fn(),
}));
vi.mock("@playaos/api-client", () => ({ createClient: mocks.client }));
vi.mock("./current-member", () => ({ getCurrentMember: mocks.member }));
vi.mock("./token", () => ({ getMemberToken: mocks.token }));
vi.mock("./env", () => ({
  getPlayaosApiKey: () => "camp-key",
  getPlayaosApiUrl: () => "https://api.playaos.app/api/v1",
}));
vi.mock("@/lib/queries/profiles", () => ({
  isAdminLevelRole: (role: string) => ["admin", "super_admin"].includes(role),
}));

import { getPlayaosAdminDashboard } from "./admin-dashboard";

describe("Waffles admin dashboard API boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.member.mockResolvedValue({ role: "admin", adminRoles: [], isDeveloper: false });
    mocks.token.mockResolvedValue("member-token");
    mocks.org.mockResolvedValue({ name: "Waffles & House", activeCampYear: 2027 });
    mocks.dashboard.mockResolvedValue({ year: 2027, totalHeadcount: 42 });
    mocks.withMember.mockReturnValue({ org: { get: mocks.org }, reports: { dashboard: mocks.dashboard } });
    mocks.client.mockReturnValue({ withMember: mocks.withMember });
  });

  it("uses a verified member token and the server's active year", async () => {
    const data = await getPlayaosAdminDashboard();
    expect(mocks.withMember).toHaveBeenCalledWith("member-token");
    expect(mocks.dashboard).toHaveBeenCalledWith({ year: 2027, asOf: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(data.campName).toBe("Waffles & House");
  });

  it("uses the Pacific camp date at a UTC day boundary", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-10-12T01:00:00Z"));
      await getPlayaosAdminDashboard();
      expect(mocks.dashboard).toHaveBeenCalledWith({ year: 2027, asOf: "2026-10-11" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not request org metrics for an unauthorized member", async () => {
    mocks.member.mockResolvedValue({ role: "member", adminRoles: [], isDeveloper: false });
    await expect(getPlayaosAdminDashboard()).rejects.toThrow("Admin access required");
    expect(mocks.client).not.toHaveBeenCalled();
  });

  it("requires an authenticated member and a token", async () => {
    mocks.member.mockResolvedValue(null);
    await expect(getPlayaosAdminDashboard()).rejects.toThrow();
    mocks.member.mockResolvedValue({ role: "admin", adminRoles: [], isDeveloper: false });
    mocks.token.mockResolvedValue(null);
    await expect(getPlayaosAdminDashboard()).rejects.toThrow();
    expect(mocks.client).not.toHaveBeenCalled();
  });

  it("propagates failed metrics instead of inventing zero counts", async () => {
    mocks.dashboard.mockRejectedValueOnce(new Error("API unavailable"));
    await expect(getPlayaosAdminDashboard()).rejects.toThrow("API unavailable");
  });
});
