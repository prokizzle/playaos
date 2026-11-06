import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  select: vi.fn(),
  scholarship: vi.fn(),
  code: vi.fn(),
  transaction: vi.fn(),
  secrets: vi.fn(),
  get: vi.fn(),
  txSelect: vi.fn(),
  txUpdate: vi.fn(),
  txSet: vi.fn(),
  txWhere: vi.fn(),
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { scholarships: { findFirst: m.scholarship }, discountCodes: { findFirst: m.code } },
    select: m.select,
    transaction: m.transaction,
  },
}));
vi.mock("../givebutter/credentials", () => ({ getGivebutterSecrets: m.secrets }));
vi.mock("../givebutter/client", () => ({
  GivebutterClient: class {
    getDiscountCode = m.get;
  },
}));

const { getScholarshipStats, readScholarshipProviderState, refreshScholarshipProviderState } = await import(
  "./admin-read"
);

const linkedCode = { id: "code-1", givebutterCampaignId: "42", givebutterDiscountCodeId: "99" };

/** A select chain whose terminal call resolves to `rows` (awaited `.where()` or `.limit()`). */
function chain(rows: unknown[]) {
  const c = {
    from: vi.fn(),
    where: vi.fn(),
    for: vi.fn(),
    limit: vi.fn().mockResolvedValue(rows),
  };
  c.from.mockReturnValue(c);
  c.for.mockReturnValue(c);
  c.where.mockReturnValue(Object.assign(Promise.resolve(rows), c));
  return c;
}

function lockedScholarship(row: unknown) {
  const tx = {
    select: m.txSelect.mockReturnValue(chain(row ? [row] : [])),
    update: m.txUpdate.mockReturnValue({ set: m.txSet.mockReturnValue({ where: m.txWhere }) }),
  };
  m.transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));
}

beforeEach(() => {
  vi.resetAllMocks();
  m.scholarship.mockResolvedValue({ discountCodeId: "code-1" });
  m.code.mockResolvedValue(linkedCode);
  m.secrets.mockResolvedValue({ apiKey: "key" });
  m.get.mockResolvedValue({ active: true, used: 0 });
  m.txWhere.mockResolvedValue(undefined);
});

describe("getScholarshipStats", () => {
  it("totals one camp year's annual rows", async () => {
    const c = chain([
      { status: "assigned", amount: "50.00" },
      { status: "used", amount: "25.50" },
      { status: "used", amount: "10" },
      { status: "expired", amount: "5" },
    ]);
    m.select.mockReturnValue(c);
    await expect(getScholarshipStats("org-1", { year: 2030 })).resolves.toEqual({
      totalAssigned: 1,
      totalUsed: 2,
      totalExpired: 1,
      totalAmount: 90.5,
      usedAmount: 35.5,
    });
    const where = new PgDialect().sqlToQuery(c.where.mock.calls[0][0]);
    expect(where.sql).toContain('"scholarships"."year"');
    // Annual path excludes event rows, so a backfilled row that keeps its year is not mixed in.
    expect(where.sql).toContain('"scholarships"."event_id" is null');
    expect(where.params).toEqual(["org-1", 2030]);
  });

  it("filters event scholarships by event id, not by year", async () => {
    const c = chain([]);
    m.select.mockReturnValue(c);
    await getScholarshipStats("org-1", { year: 2030, eventId: "event-1" });
    const where = new PgDialect().sqlToQuery(c.where.mock.calls[0][0]);
    expect(where.sql).toContain('"scholarships"."event_id"');
    expect(where.params).toEqual(["org-1", "event-1"]);
  });
});

describe("readScholarshipProviderState", () => {
  it("reads the linked Givebutter code's state", async () => {
    m.get.mockResolvedValue({ active: false, used: 1 });
    await expect(readScholarshipProviderState("org-1", "s1")).resolves.toEqual({
      codeId: "code-1",
      givebutterActive: false,
      givebutterUsed: 1,
    });
    expect(m.get).toHaveBeenCalledWith("42", "99");
    expect(m.secrets).toHaveBeenCalledWith("org-1");
  });

  it("is not found for another camp's scholarship and conflicts without a linked provider code", async () => {
    m.scholarship.mockResolvedValueOnce(undefined);
    await expect(readScholarshipProviderState("org-1", "s1")).rejects.toMatchObject({ code: "NOT_FOUND" });

    m.scholarship.mockResolvedValueOnce({ discountCodeId: null });
    await expect(readScholarshipProviderState("org-1", "s1")).rejects.toMatchObject({ code: "CONFLICT" });

    m.code.mockResolvedValueOnce({ ...linkedCode, givebutterDiscountCodeId: null });
    await expect(readScholarshipProviderState("org-1", "s1")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(m.get).not.toHaveBeenCalled();
  });

  it("conflicts when the camp has no Givebutter key", async () => {
    m.secrets.mockResolvedValue(null);
    await expect(readScholarshipProviderState("org-1", "s1")).rejects.toThrow("Givebutter is not configured");
    expect(m.get).not.toHaveBeenCalled();
  });
});

describe("refreshScholarshipProviderState", () => {
  it("reads Givebutter before the row lock, then stores active/uses on the code", async () => {
    m.get.mockResolvedValue({ active: true, used: 0 });
    lockedScholarship({ status: "assigned", discountCodeId: "code-1" });
    await expect(refreshScholarshipProviderState("org-1", "s1")).resolves.toEqual({
      givebutterActive: true,
      givebutterUsed: 0,
    });
    expect(m.get.mock.invocationCallOrder[0]).toBeLessThan(m.transaction.mock.invocationCallOrder[0] ?? 0);
    expect(m.txSet).toHaveBeenCalledWith(expect.objectContaining({ isActive: true, currentUses: 0 }));
  });

  it("never reactivates the code of a scholarship that is no longer assigned", async () => {
    m.get.mockResolvedValue({ active: true, used: 1 });
    lockedScholarship({ status: "used", discountCodeId: "code-1" });
    await refreshScholarshipProviderState("org-1", "s1");
    expect(m.txSet).toHaveBeenCalledWith(expect.objectContaining({ isActive: false, currentUses: 1 }));
  });

  it("refuses to write when the scholarship's code changed or it vanished under the lock", async () => {
    lockedScholarship({ status: "assigned", discountCodeId: "other-code" });
    await expect(refreshScholarshipProviderState("org-1", "s1")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(m.txUpdate).not.toHaveBeenCalled();

    lockedScholarship(null);
    await expect(refreshScholarshipProviderState("org-1", "s1")).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(m.txUpdate).not.toHaveBeenCalled();
  });
});
