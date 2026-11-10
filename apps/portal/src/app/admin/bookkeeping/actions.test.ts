import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockFindFirst,
  mockProfileFindFirst,
  mockUpdate,
  mockUpdateReturning,
  mockInsert,
  mockInsertValues,
  mockExecute,
  mockTransaction,
  mockRequireAdminContext,
  mockRequireOrgContext,
} = vi.hoisted(() => {
  const mockUpdateReturning = vi.fn().mockResolvedValue([{ id: "year-1" }]);
  const mockUpdate = vi.fn((..._args: unknown[]) => ({
    set: vi.fn(() => ({
      where: vi.fn(() => ({
        returning: mockUpdateReturning,
      })),
    })),
  }));
  const mockInsertValues = vi.fn().mockResolvedValue(undefined);
  const mockInsert = vi.fn((..._args: unknown[]) => ({ values: mockInsertValues }));
  const mockExecute = vi.fn();
  const mockTransaction = vi.fn(async (fn: (tx: unknown) => Promise<void>) => {
    const tx = {
      update: mockUpdate,
      execute: mockExecute,
    };
    await fn(tx);
  });

  return {
    mockFindFirst: vi.fn(),
    mockProfileFindFirst: vi.fn(),
    mockUpdate,
    mockUpdateReturning,
    mockInsert,
    mockInsertValues,
    mockExecute,
    mockTransaction,
    mockRequireAdminContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "profile-1" }),
    mockRequireOrgContext: vi.fn().mockResolvedValue({ orgId: "org-1" }),
  };
});

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      campYears: {
        findFirst: (...args: unknown[]) => mockFindFirst(...args),
      },
      profiles: {
        findFirst: (...args: unknown[]) => mockProfileFindFirst(...args),
      },
    },
    update: (...args: unknown[]) => mockUpdate(...args),
    insert: (...args: unknown[]) => mockInsert(...args),
    execute: (...args: unknown[]) => mockExecute(...args),
    transaction: (...args: unknown[]) => mockTransaction(...(args as [never])),
  },
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireAdminContext: mockRequireAdminContext,
  requireOrgContext: mockRequireOrgContext,
}));

vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: {
    adminBookkeeping: vi.fn(),
    settingsYears: vi.fn(),
  },
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveYear: vi.fn(),
}));

vi.mock("@playa-os/portal-infra/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

import { getActiveYear } from "@playa-os/portal-data/queries/active-year";

import { activateYear, closeYear, startCampYear } from "./actions";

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
  mockProfileFindFirst.mockResolvedValue({ role: "admin", adminRoles: ["finance"], isDeveloper: false });
  mockUpdateReturning.mockResolvedValue([{ id: "year-1" }]);
});

describe("activateYear", () => {
  it("returns error when finance role is missing", async () => {
    mockProfileFindFirst.mockResolvedValue({ role: "admin", adminRoles: ["operations"], isDeveloper: false });

    const result = await activateYear(2026);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("Finance role required");
    }
    expect(mockFindFirst).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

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

  it("returns conflict when the planning year changes before update", async () => {
    vi.mocked(getActiveYear).mockResolvedValue(null);
    mockFindFirst.mockResolvedValue({ status: "planning" });
    mockUpdateReturning.mockResolvedValue([]);

    const result = await activateYear(2026);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("no longer in planning state");
    }
  });
});

describe("startCampYear", () => {
  it("inserts an active year when the org has none", async () => {
    mockFindFirst.mockResolvedValue(undefined);

    const result = await startCampYear(2026);

    expect(result.success).toBe(true);
    expect(mockInsert).toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({ year: 2026, status: "active", orgId: "org-1" }),
    );
  });

  it("returns conflict when the org already has camp years", async () => {
    mockFindFirst.mockResolvedValue({ year: 2025 });

    const result = await startCampYear(2026);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("already has camp years");
    }
    expect(mockInsert).not.toHaveBeenCalled();
  });
});

describe("closeYear", () => {
  it("returns error when finance role is missing", async () => {
    mockProfileFindFirst.mockResolvedValue({ role: "admin", adminRoles: ["operations"], isDeveloper: false });

    const result = await closeYear(2026);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("Finance role required");
    }
    expect(mockFindFirst).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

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
    // The rollover RPC is org-scoped (PLA-1295): it must receive the session org.
    const rendered = new PgDialect().sqlToQuery(mockExecute.mock.calls[0][0] as never);
    expect(rendered.sql).toContain("rollover_year");
    expect(rendered.params).toEqual(["org-1", 2026, 2027]);
  });

  it("does not run rollover when active year changes before update", async () => {
    mockFindFirst.mockResolvedValue({ status: "active" });
    mockUpdateReturning.mockResolvedValue([]);

    const result = await closeYear(2026);

    expect(result.success).toBe(false);
    expect(mockExecute).not.toHaveBeenCalled();
  });
});
