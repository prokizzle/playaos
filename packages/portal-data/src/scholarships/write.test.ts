import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockSyncGivebutter, mockDeactivate, mockReactivate, mockSyncReactivated, mockSyncUsage } = vi.hoisted(() => ({
  mockSyncGivebutter: vi.fn(),
  mockDeactivate: vi.fn(),
  mockReactivate: vi.fn(),
  mockSyncReactivated: vi.fn(),
  mockSyncUsage: vi.fn(),
}));

vi.mock("../payments/succeeded-payments", () => ({
  hasSucceededPayment: vi.fn().mockResolvedValue(true),
  NO_SUCCEEDED_PAYMENT_MESSAGE: "No succeeded payment",
}));
vi.mock("../services/scholarship-sync", () => ({
  syncScholarshipCodeToGivebutter: mockSyncGivebutter,
  deactivateDiscountCode: mockDeactivate,
  reactivateDiscountCode: mockReactivate,
  syncReactivatedDiscountCode: mockSyncReactivated,
  syncDiscountCodeUsage: mockSyncUsage,
}));

import { discountCodeEvents, discountCodes, scholarships } from "@playa-os/db/schema";

import { hasSucceededPayment } from "../payments/succeeded-payments";
import { createScholarship, deleteScholarship, updateScholarshipStatus } from "./write";

const ORG = "org-1";
const ANNUAL = { kind: "annual", year: 2026 } as const;
const EVENT = { kind: "event", eventId: "event-1" } as const;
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
      eventParticipations: { findFirst: vi.fn().mockResolvedValue({ profileId: "u1" }) },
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
      scope: ANNUAL,
      data: { userId: "u1", promoCode: "camp50", discountAmount: 50 },
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.promoCode).toBe("CAMP50");
    expect(mockSyncGivebutter).toHaveBeenCalledWith("dc1", ORG, { year: 2026 });
  });

  it("creates an event scholarship without a year and explicitly enables its code for that event", async () => {
    const res = await createScholarship({
      db: makeDb(),
      orgId: ORG,
      scope: EVENT,
      data: { userId: "u1", promoCode: "event50", discountAmount: 50 },
    });
    expect(res.ok).toBe(true);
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
    // The event code syncs to its event's Base Dues campaign (playa-0i3qp.11.4.12).
    expect(mockSyncGivebutter).toHaveBeenCalledWith("dc1", ORG, { eventId: "event-1" });
  });

  it("rejects a draft event scholarship", async () => {
    const db = makeDb();
    (db as { query: { events: { findFirst: ReturnType<typeof vi.fn> } } }).query.events.findFirst = vi
      .fn()
      .mockResolvedValue({ id: "event-1", status: "draft", preset: null, featureOverrides: {} });
    const res = await createScholarship({
      db,
      orgId: ORG,
      scope: EVENT,
      data: { userId: "u1", promoCode: "draft", discountAmount: 10 },
    });
    expect(res).toMatchObject({ ok: false, code: "conflict" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("rejects an event scholarship for a member who does not take part in the event", async () => {
    const db = makeDb();
    (
      db as { query: { eventParticipations: { findFirst: ReturnType<typeof vi.fn> } } }
    ).query.eventParticipations.findFirst = vi.fn().mockResolvedValue(undefined);
    const res = await createScholarship({
      db,
      orgId: ORG,
      scope: EVENT,
      data: { userId: "u1", promoCode: "outsider", discountAmount: 10 },
    });
    expect(res).toMatchObject({ ok: false, code: "conflict", error: "Member is not a participant of this event" });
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
      scope: { kind: "event", eventId: "event-2" },
      data: { userId: "u1", promoCode: "cross-org", discountAmount: 10 },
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
      scope: EVENT,
      data: { userId: "u1", promoCode: "disabled", discountAmount: 10 },
    });
    expect(res).toMatchObject({ ok: false, code: "forbidden" });
    expect(mockInsertValues).not.toHaveBeenCalled();
  });

  it("conflicts on a duplicate promo code", async () => {
    const db = makeDb();
    (db as { insert: unknown }).insert = () => ({
      values: () => ({ returning: () => Promise.reject(Object.assign(new Error("dup"), { code: "23505" })) }),
    });
    const res = await createScholarship({
      db,
      orgId: ORG,
      scope: ANNUAL,
      data: { userId: "u1", promoCode: "X", discountAmount: 10 },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("conflict");
  });

  it("rolls the code back when the Givebutter sync fails", async () => {
    mockSyncGivebutter.mockRejectedValue(new Error("givebutter down"));
    const res = await createScholarship({
      db: makeDb(),
      orgId: ORG,
      scope: ANNUAL,
      data: { userId: "u1", promoCode: "X", discountAmount: 10 },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("upstream");
    expect(mockDeleteWhere).toHaveBeenCalled();
  });

  it("rolls an event code back when its Givebutter sync fails, as for an annual one", async () => {
    mockSyncGivebutter.mockRejectedValue(new Error("givebutter down"));
    const res = await createScholarship({
      db: makeDb(),
      orgId: ORG,
      scope: EVENT,
      data: { userId: "u1", promoCode: "event50", discountAmount: 50 },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("upstream");
    expect(mockDeleteWhere).toHaveBeenCalled();
    expect(mockInsertValues).not.toHaveBeenCalledWith(scholarships, expect.anything());
  });

  it("writes the resolved annual year to the code and the scholarship", async () => {
    const res = await createScholarship({
      db: makeDb(),
      orgId: ORG,
      scope: { kind: "annual", year: 2024 },
      data: { userId: "u1", promoCode: "X", discountAmount: 1 },
    });
    expect(res.ok).toBe(true);
    expect(mockInsertValues).toHaveBeenCalledWith(discountCodes, expect.objectContaining({ year: 2024 }));
    expect(mockInsertValues).toHaveBeenCalledWith(scholarships, expect.objectContaining({ year: 2024, eventId: null }));
    expect(mockInsertValues).not.toHaveBeenCalledWith(discountCodeEvents, expect.anything());
  });

  it("rejects a userId from another org", async () => {
    const db = makeDb();
    (db as { query: { profiles: { findFirst: ReturnType<typeof vi.fn> } } }).query.profiles.findFirst = vi
      .fn()
      .mockResolvedValue(null);
    const res = await createScholarship({
      db,
      orgId: ORG,
      scope: ANNUAL,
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

  it("reactivates an expired event scholarship in the transaction and re-creates its code after commit", async () => {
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
    expect(mockReactivate).toHaveBeenCalledWith("dc1", ORG, expect.anything());
    expect(mockSyncReactivated).toHaveBeenCalledWith("dc1", ORG, "event-1");
    // After the transaction resolved, never inside it (#2380 review: the sync writes via dbAdmin).
    expect(mockSyncReactivated.mock.invocationCallOrder[0]).toBeGreaterThan(mockReactivate.mock.invocationCallOrder[0]);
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
    expect(mockReactivate).toHaveBeenCalledWith("dc1", ORG, expect.anything());
    expect(mockSyncReactivated).toHaveBeenCalledWith("dc1", ORG, undefined);
  });

  it("does not re-create the code when the reassign transaction fails", async () => {
    mockReactivate.mockRejectedValueOnce(new Error("write failed"));
    const res = await updateScholarshipStatus({
      db: makeDb({ id: "s1", userId: "u1", year: 2026, discountCodeId: "dc1", status: "expired" }),
      orgId: ORG,
      scholarshipId: "s1",
      status: "assigned",
    });
    expect(res.ok).toBe(false);
    expect(mockSyncReactivated).not.toHaveBeenCalled();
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
