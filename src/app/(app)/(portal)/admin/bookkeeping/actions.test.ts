import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.fn();
const mockUpdate = vi.fn(() => ({
  set: vi.fn(() => ({
    where: vi.fn(),
  })),
}));
const mockExecute = vi.fn();
const mockTransaction = vi.fn(async (fn: (tx: unknown) => Promise<void>) => {
  const tx = {
    update: mockUpdate,
    execute: mockExecute,
  };
  await fn(tx);
});

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      campYears: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
    },
    update: (...args: unknown[]) => mockUpdate(...args),
    execute: (...args: unknown[]) => mockExecute(...args),
    transaction: (...args: unknown[]) => mockTransaction(...(args as [never])),
  },
}));

vi.mock("@/lib/auth/clerk", () => ({
  requireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1" }),
}));

vi.mock("@/lib/cache", () => ({
  invalidate: {
    adminBookkeeping: vi.fn(),
    settingsYears: vi.fn(),
  },
}));

vi.mock("@/lib/queries/active-year", () => ({
  getActiveYear: vi.fn(),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { getActiveYear } from "@/lib/queries/active-year";

import { activateYear, closeYear } from "./actions";

const activeYearRow = {
  year: 2025,
  status: "active",
  orgId: "org-1",
  startedAt: null,
  finalizedAt: null,
  rolledFromYear: null,
  lessonsLearned: null,
  createdAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("activateYear", () => {
  it("returns error when a different year is already active", async () => {
    vi.mocked(getActiveYear).mockResolvedValue(activeYearRow);

    const result = await activateYear(2026);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("already active");
    }
  });

  it("no-ops when the requested year is already active", async () => {
    vi.mocked(getActiveYear).mockResolvedValue({ ...activeYearRow, year: 2026 });

    const result = await activateYear(2026);
    expect(result.success).toBe(true);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("returns error when year is not in planning state", async () => {
    vi.mocked(getActiveYear).mockResolvedValue(null);
    mockFindFirst.mockResolvedValue({ status: "finalized" });

    const result = await activateYear(2026);
    expect(result.success).toBe(false);
  });

  it("returns error when year does not exist", async () => {
    vi.mocked(getActiveYear).mockResolvedValue(null);
    mockFindFirst.mockResolvedValue(undefined);

    const result = await activateYear(2026);
    expect(result.success).toBe(false);
  });

  it("succeeds when year is in planning state and no other active year", async () => {
    vi.mocked(getActiveYear).mockResolvedValue(null);
    mockFindFirst.mockResolvedValue({ status: "planning" });

    const result = await activateYear(2026);
    expect(result.success).toBe(true);
  });
});

describe("closeYear", () => {
  it("returns error when year is not active", async () => {
    mockFindFirst.mockResolvedValue({ status: "planning" });

    const result = await closeYear(2026);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("not active");
    }
  });

  it("returns error when year is already finalized", async () => {
    mockFindFirst.mockResolvedValue({ status: "finalized" });

    const result = await closeYear(2026);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("not active");
    }
    // Should NOT call rollover
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("returns error when year does not exist", async () => {
    mockFindFirst.mockResolvedValue(undefined);

    const result = await closeYear(2026);
    expect(result.success).toBe(false);
  });

  it("succeeds when year is active and wraps in transaction", async () => {
    mockFindFirst.mockResolvedValue({ status: "active" });

    const result = await closeYear(2026);
    expect(result.success).toBe(true);
    expect(mockTransaction).toHaveBeenCalled();
  });
});
