import { beforeEach, describe, expect, it, vi } from "vitest";

const mockModerateListing = vi.fn();
const mockRequireStaff = vi.fn();

vi.mock("@playa-os/db", () => ({ moderateListing: (...a: unknown[]) => mockModerateListing(...a) }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/cache/invalidate", () => ({ invalidate: { moderationQueue: vi.fn() } }));
vi.mock("@/lib/platform-auth", () => ({ requirePlatformStaff: (...a: unknown[]) => mockRequireStaff(...a) }));

import { moderateAction } from "./actions";

beforeEach(() => {
  mockModerateListing.mockReset();
  mockRequireStaff.mockReset();
  mockRequireStaff.mockResolvedValue({ id: "staff-1", email: "s@x.co", firstName: "S", lastName: "T" });
});

describe("moderateAction", () => {
  it("gates on platform staff, then delegates to moderateListing", async () => {
    mockModerateListing.mockResolvedValue(true);
    const result = await moderateAction("l1", "remove");
    expect(mockRequireStaff).toHaveBeenCalled();
    expect(mockModerateListing).toHaveBeenCalledWith("l1", "remove");
    expect(result).toEqual({ ok: true });
  });

  it("reports a no-op (ok:false) when the update changed no row", async () => {
    mockModerateListing.mockResolvedValue(false);
    const result = await moderateAction("l1", "restore");
    expect(result).toEqual({ ok: false, error: expect.any(String) });
  });

  it("returns an error result (no throw) when moderation fails", async () => {
    mockModerateListing.mockRejectedValue(new Error("boom"));
    const result = await moderateAction("l1", "restore");
    expect(result).toEqual({ ok: false, error: expect.any(String) });
  });

  it("does not moderate when the staff gate throws (non-staff)", async () => {
    mockRequireStaff.mockRejectedValue(new Error("not found"));
    await expect(moderateAction("l1", "remove")).rejects.toThrow();
    expect(mockModerateListing).not.toHaveBeenCalled();
  });
});
