import { beforeEach, describe, expect, it, vi } from "vitest";

const whereMock = vi.fn();
const onConflictMock = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({ from: () => ({ where: whereMock }) }),
    insert: () => ({ values: () => ({ onConflictDoUpdate: onConflictMock }) }),
  },
}));
vi.mock("@playa-os/db/schema", () => ({
  campSettings: { orgId: "orgId", key: "key", value: "value" },
}));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

const { getMemberFeatureAccess, setMemberFeatureAccess } = await import("./member-features-store");

beforeEach(() => {
  vi.clearAllMocks();
  whereMock.mockResolvedValue([]);
  onConflictMock.mockResolvedValue(undefined);
});

describe("getMemberFeatureAccess", () => {
  it("defaults every feature to enabled when nothing is stored", async () => {
    const access = await getMemberFeatureAccess("org-1");
    expect(access.shifts).toBe(true);
    expect(access.directory).toBe(true);
    expect(access.marketplace).toBe(true);
  });

  it("disables only features stored as 'false'", async () => {
    whereMock.mockResolvedValue([
      { key: "member_feature.shifts", value: "false" },
      { key: "member_feature.directory", value: "true" },
    ]);
    const access = await getMemberFeatureAccess("org-1");
    expect(access.shifts).toBe(false);
    expect(access.directory).toBe(true);
    expect(access.bikes).toBe(true); // unstored -> default enabled
  });

  it("fails open (all enabled) when the query throws", async () => {
    whereMock.mockRejectedValue(new Error("db down"));
    const access = await getMemberFeatureAccess("org-1");
    expect(access.shifts).toBe(true);
  });
});

describe("setMemberFeatureAccess", () => {
  it("upserts only known feature keys", async () => {
    await setMemberFeatureAccess("org-1", { shifts: false, bogus: true });
    // shifts is known, bogus is ignored.
    expect(onConflictMock).toHaveBeenCalledTimes(1);
  });

  it("returns an error string when the write throws", async () => {
    onConflictMock.mockRejectedValue(new Error("boom"));
    const result = await setMemberFeatureAccess("org-1", { shifts: true });
    expect(result.error).toBe("boom");
  });
});
