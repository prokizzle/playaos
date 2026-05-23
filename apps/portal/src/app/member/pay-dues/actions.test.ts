import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

// Mock analytics
vi.mock("@/lib/analytics", () => ({
  EVENTS: { DUES_TIER_SELECTED: "Dues Tier Selected" },
  track: vi.fn(),
}));

// Mock Clerk auth - saveDuesTier uses getDefaultOrgId
vi.mock("@/lib/auth/clerk", () => ({
  getDefaultOrgId: vi.fn().mockResolvedValue("org-1"),
}));

// Mock isTierAllowedForTransport
const mockIsTierAllowedForTransport = vi.fn().mockReturnValue(true);
vi.mock("@/lib/content", () => ({
  isTierAllowedForTransport: (...args: unknown[]) => mockIsTierAllowedForTransport(...args),
}));

// Mock logger
vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
}));

// Mock cache
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    memberPayDues: vi.fn(),
  },
}));

// Drizzle mock helpers
const mockFindFirst = vi.fn();
const mockUpdateWhere = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  db: {
    query: {
      memberCampYears: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
    update: () => ({
      set: () => ({
        where: (...args: unknown[]) => {
          mockUpdateWhere(...args);
          return Promise.resolve();
        },
      }),
    }),
  },
}));

import { saveDuesTier } from "./actions";

describe("saveDuesTier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpdateWhere.mockResolvedValue(undefined);
    mockIsTierAllowedForTransport.mockReturnValue(true);
  });

  it("saves tier when no transport restriction", async () => {
    mockFindFirst.mockResolvedValueOnce({ transportMode: "personal_vehicle" });

    const result = await saveDuesTier("user-123", "base");

    expect(result).toEqual({ success: true });
    expect(mockUpdateWhere).toHaveBeenCalled();
  });

  it("allows supporter tier for burner_air", async () => {
    mockFindFirst.mockResolvedValueOnce({ transportMode: "burner_air" });

    const result = await saveDuesTier("user-123", "supporter");

    expect(result).toEqual({ success: true });
  });

  it("allows patron tier for burner_air", async () => {
    mockFindFirst.mockResolvedValueOnce({ transportMode: "burner_air" });

    const result = await saveDuesTier("user-123", "patron");

    expect(result).toEqual({ success: true });
  });

  it("rejects base tier for burner_air", async () => {
    mockFindFirst.mockResolvedValueOnce({ transportMode: "burner_air" });
    mockIsTierAllowedForTransport.mockReturnValueOnce(false);

    const result = await saveDuesTier("user-123", "base");

    expect(result).toEqual({ error: "Your transport mode requires a minimum Supporter tier" });
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("rejects standard tier for private_plane", async () => {
    mockFindFirst.mockResolvedValueOnce({ transportMode: "private_plane" });
    mockIsTierAllowedForTransport.mockReturnValueOnce(false);

    const result = await saveDuesTier("user-123", "standard");

    expect(result).toEqual({ error: "Your transport mode requires a minimum Supporter tier" });
    expect(mockUpdateWhere).not.toHaveBeenCalled();
  });

  it("allows base tier when transport_mode is null", async () => {
    mockFindFirst.mockResolvedValueOnce({ transportMode: null });

    const result = await saveDuesTier("user-123", "base");

    expect(result).toEqual({ success: true });
  });
});
