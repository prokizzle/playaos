import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => {
  const insertReturning = vi.fn();
  const makeValuesResult = () => {
    const onConflictDoNothing = vi.fn(() => ({
      returning: (...args: unknown[]) => insertReturning(...args),
    }));
    return Object.assign(Promise.resolve(undefined), { onConflictDoNothing });
  };
  const insertChain = { values: vi.fn(() => makeValuesResult()) };
  const deleteWhere = vi.fn().mockResolvedValue(undefined);
  const deleteChain = { where: deleteWhere };

  const selectWhere = vi.fn().mockResolvedValue([]);
  const innerJoin = vi.fn(() => ({ where: selectWhere }));
  const selectFrom = vi.fn(() => ({
    innerJoin,
    where: selectWhere,
  }));
  const select = vi.fn(() => ({ from: selectFrom }));

  return {
    query: {
      reminderSettings: { findMany: vi.fn() },
      documents: { findMany: vi.fn() },
      profiles: { findMany: vi.fn() },
      documentSignatures: { findMany: vi.fn() },
      campYears: { findFirst: vi.fn() },
    },
    insert: vi.fn(() => insertChain),
    delete: vi.fn(() => deleteChain),
    select,
    insertReturning,
    selectWhere,
    innerJoin,
    insertChain,
  };
});

const sendEmail = vi.hoisted(() => vi.fn());
const getEnabledReminderTypes = vi.hoisted(() => vi.fn());
const fetchAllMemberReadiness = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => ({
  reminderSends: {
    id: "rs.id",
    orgId: "rs.orgId",
    type: "rs.type",
    profileId: "rs.profileId",
    isoWeek: "rs.isoWeek",
  },
  campYears: { orgId: "cy.orgId", year: "cy.year", status: "cy.status" },
  organizations: { id: "o.id", slug: "o.slug" },
  profiles: {
    id: "p.id",
    orgId: "p.orgId",
    status: "p.status",
    name: "p.name",
    email: "p.email",
    profilePhotoPath: "p.profilePhotoPath",
    profilePhotoOriginalPath: "p.profilePhotoOriginalPath",
    onboardingPasswordDone: "p.onboardingPasswordDone",
  },
  memberCampYears: {
    userId: "mcy.userId",
    orgId: "mcy.orgId",
    year: "mcy.year",
    attendanceResponse: "mcy.attendanceResponse",
    transportMode: "mcy.transportMode",
    arrivalDate: "mcy.arrivalDate",
    departureDate: "mcy.departureDate",
    wantsBikeRental: "mcy.wantsBikeRental",
    cookOrCleanPreference: "mcy.cookOrCleanPreference",
  },
  userPaymentStatus: {
    userId: "ups.userId",
    orgId: "ups.orgId",
    name: "ups.name",
    email: "ups.email",
    year: "ups.year",
    balance: "ups.balance",
    paymentStatus: "ups.paymentStatus",
  },
  documents: {
    orgId: "d.orgId",
    documentType: "d.documentType",
    isActive: "d.isActive",
    year: "d.year",
    deadline: "d.deadline",
  },
  documentSignatures: {
    orgId: "ds.orgId",
    documentId: "ds.documentId",
    userId: "ds.userId",
  },
}));
vi.mock("drizzle-orm", () => ({
  and: vi.fn((...args: unknown[]) => ({ type: "and", args })),
  eq: vi.fn((left: unknown, right: unknown) => ({ type: "eq", left, right })),
  inArray: vi.fn((left: unknown, right: unknown) => ({ type: "inArray", left, right })),
  isNotNull: vi.fn((col: unknown) => ({ type: "isNotNull", col })),
  isNull: vi.fn((col: unknown) => ({ type: "isNull", col })),
  sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({ type: "sql", strings, values })),
}));
vi.mock("./client", () => ({ sendEmail }));
vi.mock("../settings/reminder-settings", () => ({
  getEnabledReminderTypes,
}));
vi.mock("../gates/bulk", () => ({ fetchAllMemberReadiness }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@playa-os/shared", () => ({
  orgOrigin: (slug: string) => `https://${slug}.playaos.app`,
}));
vi.mock("./templates/payment-reminder", () => ({
  PaymentReminderEmail: () => null,
}));
vi.mock("./templates/onboarding-reminder", () => ({
  OnboardingReminderEmail: () => null,
}));
vi.mock("./templates/document-reminder", () => ({
  DocumentReminderEmail: () => null,
}));
vi.mock("./templates/generic-reminder", () => ({
  GenericReminderEmail: () => null,
}));

const { claimReminderSend, isoWeekKey, runMemberReminders, runOrgMemberReminders } = await import("./send-reminders");

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.insertReturning.mockResolvedValue([{ id: "claim-1" }]);
  sendEmail.mockResolvedValue({ success: true });
  getEnabledReminderTypes.mockResolvedValue(new Set(["payment"]));
  dbMock.selectWhere.mockResolvedValue([]);
  fetchAllMemberReadiness.mockResolvedValue([]);
});

describe("isoWeekKey", () => {
  it("formats an ISO week string", () => {
    expect(isoWeekKey(new Date("2026-09-16T12:00:00Z"))).toMatch(/^2026-W\d{2}$/);
  });

  it("uses the UTC calendar day so local TZ cannot shift the week key", () => {
    // 2026-01-01 00:30 UTC is still 2025-12-31 in US timezones if local getters are used.
    expect(isoWeekKey(new Date("2026-01-01T00:30:00Z"))).toBe("2026-W01");
  });
});

describe("claimReminderSend", () => {
  it("returns true when the insert wins", async () => {
    dbMock.insertReturning.mockResolvedValueOnce([{ id: "1" }]);
    await expect(
      claimReminderSend({ orgId: "org-1", type: "payment", profileId: "p1", isoWeek: "2026-W38" }),
    ).resolves.toBe(true);
  });

  it("returns false on conflict (already sent this week)", async () => {
    dbMock.insertReturning.mockResolvedValueOnce([]);
    await expect(
      claimReminderSend({ orgId: "org-1", type: "payment", profileId: "p1", isoWeek: "2026-W38" }),
    ).resolves.toBe(false);
  });
});

describe("runOrgMemberReminders", () => {
  it("sends payment reminders for unpaid active members and claims the ledger", async () => {
    dbMock.selectWhere.mockResolvedValueOnce([
      {
        userId: "p1",
        name: "Ada Lovelace",
        email: "ada@example.com",
        balance: "42.50",
        status: "active",
      },
    ]);

    const stats = await runOrgMemberReminders("org-1", "waffles", 2026, {
      now: new Date("2026-09-16T12:00:00Z"),
    });

    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "ada@example.com",
        emailType: "payment_reminder",
        orgId: "org-1",
        memberId: "p1",
      }),
    );
    expect(stats.sent).toBe(1);
    expect(stats.claimed).toBe(1);
  });

  it("skips send when the weekly claim loses", async () => {
    dbMock.insertReturning.mockResolvedValueOnce([]);
    dbMock.selectWhere.mockResolvedValueOnce([
      {
        userId: "p1",
        name: "Ada Lovelace",
        email: "ada@example.com",
        balance: "10",
        status: "active",
      },
    ]);

    const stats = await runOrgMemberReminders("org-1", "waffles", 2026);

    expect(sendEmail).not.toHaveBeenCalled();
    expect(stats.sent).toBe(0);
    expect(stats.skipped).toBe(1);
  });

  it("keeps the ledger claim when sendEmail returns success:false", async () => {
    sendEmail.mockResolvedValueOnce({ success: false, error: "Queue error" });
    dbMock.selectWhere.mockResolvedValueOnce([
      {
        userId: "p1",
        name: "Ada Lovelace",
        email: "ada@example.com",
        balance: "10",
        status: "active",
      },
    ]);

    const stats = await runOrgMemberReminders("org-1", "waffles", 2026, {
      now: new Date("2026-09-16T12:00:00Z"),
    });

    expect(stats.claimed).toBe(1);
    expect(stats.sent).toBe(0);
    expect(dbMock.delete).not.toHaveBeenCalled();
  });

  it("sends no full-size reminders when no members need an original photo", async () => {
    getEnabledReminderTypes.mockResolvedValueOnce(new Set(["photo_fullsize"]));

    const stats = await runOrgMemberReminders("org-1", "waffles", 2026);

    expect(sendEmail).not.toHaveBeenCalled();
    expect(stats.sent).toBe(0);
  });
});

describe("runMemberReminders", () => {
  it("iterates orgs with an active camp year", async () => {
    dbMock.selectWhere.mockResolvedValueOnce([{ orgId: "org-1", year: 2026, slug: "waffles" }]);
    getEnabledReminderTypes.mockResolvedValue(new Set());

    const stats = await runMemberReminders();

    expect(stats.orgs).toBe(1);
    expect(stats.sent).toBe(0);
  });
});

describe("original photo reminders", () => {
  it("sends only for active attending members with an avatar but no original and claims the week", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["photo_fullsize"]));
    dbMock.selectWhere.mockResolvedValueOnce([{ id: "p1", name: "Ada", email: "ada@example.com" }]);
    const stats = await runOrgMemberReminders("org-1", "waffles", 2026);
    expect(stats.sent).toBe(1);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ orgId: "org-1", memberId: "p1" }));
    const filters = JSON.stringify(dbMock.selectWhere.mock.calls[0]);
    expect(filters).toContain("p.profilePhotoOriginalPath");
    expect(filters).toContain("p.profilePhotoPath");
    expect(filters).toContain("active");
    expect(filters).toContain("org-1");
    expect(dbMock.innerJoin).toHaveBeenCalledWith(expect.anything(), {
      type: "and",
      args: expect.arrayContaining([
        { type: "eq", left: "mcy.orgId", right: "org-1" },
        { type: "eq", left: "mcy.year", right: 2026 },
        { type: "eq", left: "mcy.attendanceResponse", right: "attending" },
      ]),
    });
    expect(dbMock.insertChain.values).toHaveBeenCalledWith(
      expect.objectContaining({ type: "photo_fullsize", orgId: "org-1", profileId: "p1" }),
    );
  });
  it("does not resend when the weekly claim already exists", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["photo_fullsize"]));
    dbMock.selectWhere.mockResolvedValueOnce([{ id: "p1", name: "Ada", email: "ada@example.com" }]);
    dbMock.insertReturning.mockResolvedValueOnce([]);
    const stats = await runOrgMemberReminders("org-1", "waffles", 2026);
    expect(stats.sent).toBe(0);
    expect(stats.skipped).toBe(1);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
