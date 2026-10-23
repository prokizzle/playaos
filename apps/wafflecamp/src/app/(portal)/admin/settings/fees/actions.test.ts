import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

const mockEq = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      from: vi.fn(() => ({
        update: vi.fn(() => ({ eq: mockEq })),
      })),
    }),
  ),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: { settingsFees: vi.fn() },
}));

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn(),
}));

const { currentMember } = vi.hoisted(() => ({ currentMember: vi.fn() }));

vi.mock("@/lib/playaos/token", () => ({ getMemberToken: vi.fn().mockResolvedValue("member-token") }));
vi.mock("@/lib/playaos/client", async () => {
  const { buildCampSettingsDomain } = await import("@/lib/playaos/domains/camp-settings");
  return {
    getPlayaos: () => ({
      session: { getCurrentMember: currentMember },
      campSettings: buildCampSettingsDomain(() => {
        throw new Error("Legacy test must not call API");
      }, "legacy"),
    }),
  };
});

import { invalidate } from "@/lib/cache";
import { logError, logWarning } from "@/lib/errors/logger";

import { updateFeeTier } from "./actions";

const FINANCE_MEMBER = { role: "member", adminRoles: ["finance"], isDeveloper: false };
const DEVELOPER = { role: "member", adminRoles: [], isDeveloper: true };
const PLAIN_MEMBER = { role: "member", adminRoles: [], isDeveloper: false };

function feeForm() {
  const formData = new FormData();
  formData.set("display_name", "Standard");
  formData.set("amount", "500");
  return formData;
}

describe("updateFeeTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEq.mockResolvedValue({ error: null });
    currentMember.mockResolvedValue(FINANCE_MEMBER);
  });

  it("updates fee tier and invalidates cache", async () => {
    await updateFeeTier("tier-1", feeForm());

    expect(mockEq).toHaveBeenCalledWith("id", "tier-1");
    expect(invalidate.settingsFees).toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("captures exception on error and does not invalidate cache", async () => {
    mockEq.mockResolvedValue({ error: { message: "DB error" } });

    await updateFeeTier("tier-1", feeForm());

    expect(logWarning).toHaveBeenCalledWith("DB error", { action: "updateFeeTier" });
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
  });

  it.each([
    ["finance sub-role member", FINANCE_MEMBER],
    ["developer", DEVELOPER],
  ])("lets a %s save", async (_label, member) => {
    currentMember.mockResolvedValue(member);

    await updateFeeTier("tier-1", feeForm());

    expect(mockEq).toHaveBeenCalledWith("id", "tier-1");
    expect(invalidate.settingsFees).toHaveBeenCalled();
  });

  it("rejects a plain member before writing", async () => {
    currentMember.mockResolvedValue(PLAIN_MEMBER);

    await updateFeeTier("tier-1", feeForm());

    expect(mockEq).not.toHaveBeenCalled();
    expect(invalidate.settingsFees).not.toHaveBeenCalled();
  });
});
