import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockFindFirst = vi.fn();
const mockFindMany = vi.fn();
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
    query: {
      profiles: { findFirst: (...args: unknown[]) => mockFindFirst(...args) },
      referrals: { findMany: (...args: unknown[]) => mockFindMany(...args) },
    },
    transaction: (fn: (tx: unknown) => Promise<unknown>) => mockTransaction(fn),
  },
}));

const dialect = new PgDialect();
function rendered(where: SQL): { sql: string; params: unknown[] } {
  const query = dialect.sqlToQuery(where);
  return { sql: query.sql, params: query.params };
}

const { createReferral, findEligibleReferrerByCode, isEligibleReferrerRole, listReferrals } = await import(
  "./referrals"
);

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

describe("listReferrals", () => {
  beforeEach(() => {
    mockFindMany.mockReset();
    mockFindMany.mockResolvedValue([]);
  });

  it("scopes to orgId", async () => {
    await listReferrals("org-1");
    const call = mockFindMany.mock.calls[0]?.[0] as { where?: SQL };
    expect(rendered(call.where!).params).toContain("org-1");
  });

  it("filters by referrerId when provided (PLA-1195)", async () => {
    await listReferrals("org-1", { referrerId: "member-42" });
    const call = mockFindMany.mock.calls[0]?.[0] as { where?: SQL };
    const query = rendered(call.where!);
    expect(query.params).toEqual(expect.arrayContaining(["org-1", "member-42"]));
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

it("uses a caller-owned transaction for referral lookup without checking out another connection", async () => {
  vi.clearAllMocks();
  const findFirst = vi.fn().mockResolvedValue({ id: "ref", role: "member" });
  const client = { query: { profiles: { findFirst } } } as unknown as NonNullable<
    Parameters<typeof findEligibleReferrerByCode>[2]
  >;
  await expect(findEligibleReferrerByCode("org-1", "ABCD1234", client)).resolves.toEqual({ id: "ref", role: "member" });
  expect(findFirst).toHaveBeenCalledOnce();
  expect(mockFindFirst).not.toHaveBeenCalled();
});
