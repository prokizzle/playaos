import { beforeEach, describe, expect, it, vi } from "vitest";

const mockDb = vi.hoisted(() => ({
  query: { suppressedAddresses: { findFirst: vi.fn() } },
  insert: vi.fn(),
}));

const mockOperators = vi.hoisted(() => ({
  and: vi.fn((...conditions: unknown[]) => ({ type: "and", conditions })),
  eq: vi.fn((column: unknown, value: unknown) => ({ type: "eq", column, value })),
}));

const mockSchema = vi.hoisted(() => ({
  suppressedAddresses: {
    address: "suppressed_addresses.address",
    orgId: "suppressed_addresses.org_id",
  },
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: mockDb }));
vi.mock("@playa-os/db/schema", () => mockSchema);
vi.mock("drizzle-orm", () => mockOperators);

const { isSuppressed, suppressAddress } = await import("./suppression");

beforeEach(() => {
  mockDb.query.suppressedAddresses.findFirst.mockReset();
  mockDb.insert.mockReset();
});

describe("isSuppressed", () => {
  it("normalizes addresses and scopes lookups to the org", async () => {
    mockDb.query.suppressedAddresses.findFirst.mockResolvedValue({ id: "suppression-1" });

    await expect(isSuppressed("  USER@Example.COM  ", "org-1")).resolves.toBe(true);

    expect(mockOperators.eq).toHaveBeenCalledWith("suppressed_addresses.address", "user@example.com");
    expect(mockOperators.eq).toHaveBeenCalledWith("suppressed_addresses.org_id", "org-1");
    expect(mockDb.query.suppressedAddresses.findFirst).toHaveBeenCalledWith({
      where: {
        type: "and",
        conditions: [
          { type: "eq", column: "suppressed_addresses.address", value: "user@example.com" },
          { type: "eq", column: "suppressed_addresses.org_id", value: "org-1" },
        ],
      },
      columns: { id: true },
    });
  });

  it("returns false when no suppressed row exists", async () => {
    mockDb.query.suppressedAddresses.findFirst.mockResolvedValue(null);

    await expect(isSuppressed("user@example.com", "org-1")).resolves.toBe(false);
  });
});

describe("suppressAddress", () => {
  it("normalizes addresses and stores the source email when provided", async () => {
    const values = vi.fn().mockResolvedValue(undefined);
    mockDb.insert.mockReturnValue({ values });

    await suppressAddress("  USER@Example.COM  ", "org-1", "hard_bounce", "email-1");

    expect(mockDb.insert).toHaveBeenCalledWith(mockSchema.suppressedAddresses);
    expect(values).toHaveBeenCalledWith({
      address: "user@example.com",
      orgId: "org-1",
      reason: "hard_bounce",
      sourceEmailId: "email-1",
    });
  });

  it("ignores duplicate suppression inserts", async () => {
    const values = vi.fn().mockRejectedValue({ code: "23505" });
    mockDb.insert.mockReturnValue({ values });

    await expect(suppressAddress("user@example.com", "org-1", "complaint")).resolves.toBeUndefined();
    expect(values).toHaveBeenCalledWith({
      address: "user@example.com",
      orgId: "org-1",
      reason: "complaint",
      sourceEmailId: null,
    });
  });

  it("propagates non-unique insert failures", async () => {
    const err = new Error("database unavailable");
    const values = vi.fn().mockRejectedValue(err);
    mockDb.insert.mockReturnValue({ values });

    await expect(suppressAddress("user@example.com", "org-1", "manual")).rejects.toThrow("database unavailable");
  });
});
