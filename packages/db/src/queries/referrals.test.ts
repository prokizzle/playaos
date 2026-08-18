import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.fn();
const mockTxFindFirst = vi.fn();
const mockInsert = vi.fn();
const mockTransaction = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
  fn({
    query: { profiles: { findFirst: (...args: unknown[]) => mockTxFindFirst(...args) } },
    insert: (...args: unknown[]) => mockInsert(...args),
  }),
);
vi.mock("../client", () => ({
  dbAdmin: {
    query: { profiles: { findFirst: (...args: unknown[]) => mockFindFirst(...args) } },
    transaction: (...args: unknown[]) => mockTransaction(...args),
  },
}));

const { createReferral, findEligibleReferrerByCode, isEligibleReferrerRole } = await import("./referrals");

describe("isEligibleReferrerRole", () => {
  it("allows member, admin, and super_admin regardless of status", () => {
    expect(isEligibleReferrerRole("member")).toBe(true);
    expect(isEligibleReferrerRole("admin")).toBe(true);
    expect(isEligibleReferrerRole("super_admin")).toBe(true);
  });

  it("rejects applicant codes so they cannot confer a boost", () => {
    expect(isEligibleReferrerRole("applicant")).toBe(false);
    expect(isEligibleReferrerRole(null)).toBe(false);
    expect(isEligibleReferrerRole(undefined)).toBe(false);
  });
});

describe("findEligibleReferrerByCode", () => {
  beforeEach(() => {
    mockFindFirst.mockReset();
  });

  it("looks up by org + code constrained to eligible roles", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "p1", role: "member" });
    const row = await findEligibleReferrerByCode("org-1", "ABCD1234");
    expect(row).toEqual({ id: "p1", role: "member" });
    expect(mockFindFirst).toHaveBeenCalledOnce();
    const arg = mockFindFirst.mock.calls[0]?.[0] as { where?: unknown };
    expect(arg.where).toBeDefined();
  });

  it("returns null for an empty code without querying", async () => {
    expect(await findEligibleReferrerByCode("org-1", "")).toBeNull();
    expect(mockFindFirst).not.toHaveBeenCalled();
  });
});

describe("createReferral", () => {
  beforeEach(() => {
    mockTxFindFirst.mockReset();
    mockInsert.mockReset();
    mockTransaction.mockClear();
  });

  it("returns null and does not insert when the referrer is an applicant", async () => {
    mockTxFindFirst.mockResolvedValueOnce({ id: "p-app", role: "applicant" });
    await expect(
      createReferral("org-1", { referrerId: "p-app", referredEmail: "new@example.com" }),
    ).resolves.toBeNull();
    expect(mockInsert).not.toHaveBeenCalled();
  });
});
