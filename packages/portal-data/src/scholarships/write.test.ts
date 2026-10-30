import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetActiveYear, mockSyncGivebutter, mockDeactivate, mockReactivate, mockSyncUsage } = vi.hoisted(() => ({
  mockGetActiveYear: vi.fn(),
  mockSyncGivebutter: vi.fn(),
  mockDeactivate: vi.fn(),
  mockReactivate: vi.fn(),
  mockSyncUsage: vi.fn(),
}));

vi.mock("../queries/active-year", () => ({ getActiveYear: mockGetActiveYear }));
vi.mock("../payments/succeeded-payments", () => ({
  hasSucceededPayment: vi.fn().mockResolvedValue(true),
  NO_SUCCEEDED_PAYMENT_MESSAGE: "No succeeded payment",
}));
vi.mock("../services/scholarship-sync", () => ({
  syncScholarshipCodeToGivebutter: mockSyncGivebutter,
  deactivateDiscountCode: mockDeactivate,
  reactivateDiscountCode: mockReactivate,
  syncDiscountCodeUsage: mockSyncUsage,
}));

import { discountCodeEvents, discountCodes, scholarships } from "@playa-os/db/schema";

import { hasSucceededPayment } from "../payments/succeeded-payments";
import { createScholarship, deleteScholarship, updateScholarshipStatus } from "./write";

const ORG = "org-1";
const SCHOLARSHIP_ROW = {
  id: "s1",
  orgId: ORG,
  userId: "u1",
  promoCode: "CAMP50",
  discountAmount: "50.00",
  reason: null,
  status: "assigned",
  year: 2026,
  usedAt: null,
  discountCodeId: "dc1",
};

const mockDeleteWhere = vi.fn();
const mockInsertValues = vi.fn();

function makeDb(
  existing: {
    id: string;
    userId: string;
    eventId?: string | null;
    year: number | null;
    discountCodeId: string | null;
    status: string;
  } | null = {
    id: "s1",
    userId: "u1",
    eventId: null,
    year: 2026,
    discountCodeId: "dc1",
    status: "assigned",
  },
) {
  const db = {
    query: {
      scholarships: { findFirst: vi.fn(async () => existing) },
      profiles: { findFirst: vi.fn().mockResolvedValue({ id: "u1" }) },
      events: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ id: "event-1", status: "published", preset: null, featureOverrides: {} }),
      },
      organizations: { findFirst: vi.fn().mockResolvedValue({ preset: null, features: {} }) },
    },
    select: () => ({
      from: () => ({ where: () => ({ for: () => ({ limit: () => Promise.resolve(existing ? [existing] : []) }) }) }),
    }),
    insert: (table: unknown) => ({
      values: (values: unknown) => {
        mockInsertValues(table, values);
        return { returning: () => Promise.resolve(table === discountCodes ? [{ id: "dc1" }] : [SCHOLARSHIP_ROW]) };
      },
    }),
    update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve([SCHOLARSHIP_ROW]) }) }) }),
    delete: () => ({ where: mockDeleteWhere }),
    transaction: async (cb: (tx: unknown) => Promise<unknown>) => cb(db),
  };
  return db as never;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetActiveYear.mockResolvedValue({ year: 2026 });
  mockSyncGivebutter.mockResolvedValue(undefined);
  mockDeactivate.mockResolvedValue(undefined);
  mockReactivate.mockResolvedValue(undefined);
  mockSyncUsage.mockResolvedValue(undefined);
  mockDeleteWhere.mockResolvedValue(undefined);
});

describe("createScholarship", () => {
  it("creates the code and scholarship", async () => {
    const res = await createScholarship({
      db: makeDb(),
      orgId: ORG,
      data: { userId: "u1", promoCode: "camp50", discountAmount: 50 },
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.promoCode).toBe("CAMP50");
    expect(mockSyncGivebutter).toHaveBeenCalledWith("dc1", ORG);
  });

  it("creates an event scholarship without a year and explicitly enables its code for that event", async () => {
    const res = await createScholarship({
      db: makeDb(),
      orgId: ORG,
      data: { userId: "u1", promoCode: "event50", discountAmount: 50, eventId: "event-1" },
    });
    expect(res.ok).toBe(true);
    expect(mockGetActiveYear).not.toHaveBeenCalled();
    expect(mockInsertValues).toHaveBeenCalledWith(discountCodes, expect.objectContaining({ year: null }));
    expect(mockInsertValues).toHaveBeenCalledWith(discountCodeEvents, {
      orgId: ORG,
      discountCodeId: "dc1",
      eventId: "event-1",
    });
    expect(mockInsertValues).toHaveBeenCalledWith(
      scholarships,
      expect.objectContaining({ year: null, eventId: "event-1" }),
    );
    expect(mockSyncGivebutter).not.toHaveBeenCalled();
  });

  it("rejects a draft event scholarship", async () => {
    const db = makeDb();
    (db as { query: { events: { findFirst: ReturnType<typeof vi.fn> } } }).query.events.findFirst = vi
      .fn()
      .mockResolvedValue({ id: "event-1", status: "draft", preset: null, featureOverrides: {} });
    const res = await createScholarship({
      db,
      orgId: ORG,
      data: { userId: "u1", promoCode: "draft", discountAmount: 10, eventId: "event-1" },
    });
    expect(res).toMatchObject({ ok: false, code: "conflict" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects an event ID outside the organization", async () => {
    const db = makeDb();
    (db as { query: { events: { findFirst: ReturnType<typeof vi.fn> } } }).query.events.findFirst = vi
      .fn()
      .mockResolvedValue(null);
    const res = await createScholarship({
      db,
      orgId: ORG,
      data: { userId: "u1", promoCode: "cross-org", discountAmount: 10, eventId: "event-2" },
    });
    expect(res).toMatchObject({ ok: false, code: "not_found" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects an event when its dues capability is disabled", async () => {
    const db = makeDb();
    (db as { query: { events: { findFirst: ReturnType<typeof vi.fn> } } }).query.events.findFirst = vi
      .fn()
      .mockResolvedValue({
        id: "event-1",
        status: "published",
        preset: null,
        featureOverrides: { DuesPayments: false },
      });
    const res = await createScholarship({
      db,
      orgId: ORG,
      data: { userId: "u1", promoCode: "disabled", discountAmount: 10, eventId: "event-1" },
    });
    expect(res).toMatchObject({ ok: false, code: "forbidden" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("conflicts on a duplicate promo code", async () => {
    const db = makeDb();
    (db as { insert: unknown }).insert = () => ({
      values: () => ({ returning: () => Promise.reject(Object.assign(new Error("dup"), { code: "23505" })) }),
    });
    const res = await createScholarship({ db, orgId: ORG, data: { userId: "u1", promoCode: "X", discountAmount: 10 } });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });

  it("rolls the code back when the Givebutter sync fails", async () => {
    mockSyncGivebutter.mockRejectedValue(new Error("givebutter down"));
    const res = await createScholarship({
      db: makeDb(),
      orgId: ORG,
      data: { userId: "u1", promoCode: "X", discountAmount: 10 },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("upstream");
    expect(mockDeleteWhere).toHaveBeenCalled();
  });

  it("conflicts with no active camp year", async () => {
    mockGetActiveYear.mockResolvedValue(null);
    const res = await createScholarship({
      db: makeDb(),
      orgId: ORG,
      data: { userId: "u1", promoCode: "X", discountAmount: 1 },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });

  it("rejects a userId from another org", async () => {
    const db = makeDb();
    (db as { query: { profiles: { findFirst: ReturnType<typeof vi.fn> } } }).query.profiles.findFirst = vi
      .fn()
      .mockResolvedValue(null);
    const res = await createScholarship({
      db,
      orgId: ORG,
      data: { userId: "other", promoCode: "X", discountAmount: 1 },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });
});

describe("updateScholarshipStatus", () => {
  it("moves to used and syncs usage", async () => {
    const res = await updateScholarshipStatus({ db: makeDb(), orgId: ORG, scholarshipId: "s1", status: "used" });
    expect(res.ok).toBe(true);
    expect(mockSyncUsage).toHaveBeenCalledWith("dc1", "u1", 2026, ORG, expect.anything(), null);
  });

  it("reactivates an expired event scholarship locally without provider sync", async () => {
    const res = await updateScholarshipStatus({
      db: makeDb({
        id: "s1",
        userId: "u1",
        eventId: "event-1",
        year: null,
        discountCodeId: "dc1",
        status: "expired",
      }),
      orgId: ORG,
      scholarshipId: "s1",
      status: "assigned",
    });
    expect(res.ok).toBe(true);
    expect(mockReactivate).toHaveBeenCalledWith("dc1", ORG, expect.anything(), "event-1");
    expect(mockSyncGivebutter).not.toHaveBeenCalled();
  });

  it("records event scholarship use without inventing a year", async () => {
    const res = await updateScholarshipStatus({
      db: makeDb({ id: "s1", userId: "u1", eventId: "event-1", year: null, discountCodeId: "dc1", status: "assigned" }),
      orgId: ORG,
      scholarshipId: "s1",
      status: "used",
    });
    expect(res.ok).toBe(true);
    expect(mockSyncUsage).toHaveBeenCalledWith("dc1", "u1", null, ORG, expect.anything(), "event-1");
  });

  it("rejects an invalid transition", async () => {
    const res = await updateScholarshipStatus({
      db: makeDb({ id: "s1", userId: "u1", year: 2026, discountCodeId: "dc1", status: "used" }),
      orgId: ORG,
      scholarshipId: "s1",
      status: "assigned",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });

  it("does not run side effects when the row write affects nothing", async () => {
    const db = makeDb();
    (db as { update: unknown }).update = () => ({
      set: () => ({ where: () => ({ returning: () => Promise.resolve([]) }) }),
    });
    const res = await updateScholarshipStatus({ db, orgId: ORG, scholarshipId: "s1", status: "used" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
    expect(mockSyncUsage).not.toHaveBeenCalled();
  });

  it("refuses 'used' without a succeeded payment", async () => {
    vi.mocked(hasSucceededPayment).mockResolvedValueOnce(false);
    const res = await updateScholarshipStatus({ db: makeDb(), orgId: ORG, scholarshipId: "s1", status: "used" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });

  it("returns not_found for a missing scholarship", async () => {
    const res = await updateScholarshipStatus({
      db: makeDb(null),
      orgId: ORG,
      scholarshipId: "s1",
      status: "used",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });

  it("runs expired side effects inside the same transaction (PLA-1280)", async () => {
    const res = await updateScholarshipStatus({
      db: makeDb({ id: "s1", userId: "u1", year: 2026, discountCodeId: "dc1", status: "assigned" }),
      orgId: ORG,
      scholarshipId: "s1",
      status: "expired",
    });
    expect(res.ok).toBe(true);
    expect(mockDeactivate).toHaveBeenCalledWith("dc1", ORG, expect.anything());
  });

  it("reactivates the discount code when moving back to assigned (PLA-1280)", async () => {
    const res = await updateScholarshipStatus({
      db: makeDb({ id: "s1", userId: "u1", year: 2026, discountCodeId: "dc1", status: "expired" }),
      orgId: ORG,
      scholarshipId: "s1",
      status: "assigned",
    });
    expect(res.ok).toBe(true);
    expect(mockReactivate).toHaveBeenCalledWith("dc1", ORG, expect.anything(), undefined);
  });

  it("returns internal when a side effect throws so the status write rolls back (PLA-1280)", async () => {
    mockSyncUsage.mockRejectedValueOnce(new Error("sync failed"));
    const res = await updateScholarshipStatus({ db: makeDb(), orgId: ORG, scholarshipId: "s1", status: "used" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("internal");
  });
});

describe("deleteScholarship", () => {
  it("deactivates the code then deletes", async () => {
    const res = await deleteScholarship({ db: makeDb(), orgId: ORG, scholarshipId: "s1" });
    expect(res).toEqual({ ok: true, value: { id: "s1" } });
    expect(mockDeactivate).toHaveBeenCalledWith("dc1", ORG);
  });
});
