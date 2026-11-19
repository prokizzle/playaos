import { beforeEach, describe, expect, it, vi } from "vitest";

type Filter = unknown;

const dbMock = vi.hoisted(() => {
  // Stateful stand-in for the reminder_sends event unique index: a claim wins once per key.
  const ledger = new Set<string>();
  const claimKey = (row: Record<string, unknown>) =>
    [row.orgId, row.eventId, row.type, row.profileId, row.isoWeek].map(String).join("|");
  const conflictConfigs: unknown[] = [];
  const values = vi.fn((row: Record<string, unknown>) => ({
    onConflictDoNothing: vi.fn((config: unknown) => {
      conflictConfigs.push(config);
      return {
        returning: vi.fn(async () => {
          const key = claimKey(row);
          if (ledger.has(key)) return [];
          ledger.add(key);
          return [{ id: `claim-${ledger.size}` }];
        }),
      };
    }),
  }));
  const insertChain = { values };
  const deleteWhere = vi.fn().mockResolvedValue(undefined);

  let rowsFor: (filter: Filter) => unknown[] = () => [];
  const selectWhere = vi.fn(async (filter: Filter) => rowsFor(filter));
  const leftJoin = vi.fn(() => ({ where: selectWhere }));
  const innerJoin = vi.fn((_table: unknown, _on: unknown) => ({ where: selectWhere, leftJoin }));
  const selectFrom = vi.fn(() => ({ innerJoin, where: selectWhere }));
  const select = vi.fn(() => ({ from: selectFrom }));

  return {
    query: {
      documents: { findMany: vi.fn() },
      documentSignatures: { findMany: vi.fn() },
    },
    insert: vi.fn(() => insertChain),
    delete: vi.fn(() => ({ where: deleteWhere })),
    select,
    selectWhere,
    selectFrom,
    innerJoin,
    leftJoin,
    insertChain,
    deleteWhere,
    ledger,
    conflictConfigs,
    setRows: (fn: (filter: Filter) => unknown[]) => {
      rowsFor = fn;
    },
  };
});

const sendEmail = vi.hoisted(() => vi.fn());
const getEnabledReminderTypes = vi.hoisted(() => vi.fn());
const fetchEventMemberReadiness = vi.hoisted(() => vi.fn());
const listPublishedEventWindows = vi.hoisted(() => vi.fn());
const capability = vi.hoisted(() => ({
  loadEventCapabilityContext: vi.fn(),
  isEventCampLogisticsEnabled: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema/event-participation", () => ({
  MEMBER_VISIBLE_PARTICIPATION_STATUSES: ["pending", "confirmed", "waitlisted", "legacy_unknown"],
}));
vi.mock("@playa-os/db/schema", () => ({
  reminderSends: {
    id: "rs.id",
    orgId: "rs.orgId",
    eventId: "rs.eventId",
    type: "rs.type",
    profileId: "rs.profileId",
    isoWeek: "rs.isoWeek",
  },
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
  eventParticipations: {
    id: "ep.id",
    orgId: "ep.orgId",
    eventId: "ep.eventId",
    profileId: "ep.profileId",
    status: "ep.status",
    attendanceResponse: "ep.attendanceResponse",
    arrivalDate: "ep.arrivalDate",
    departureDate: "ep.departureDate",
  },
  campParticipationDetails: {
    orgId: "cpd.orgId",
    eventId: "cpd.eventId",
    participationId: "cpd.participationId",
    transportMode: "cpd.transportMode",
    wantsBikeRental: "cpd.wantsBikeRental",
    cookOrCleanPreference: "cpd.cookOrCleanPreference",
  },
  eventUserPaymentStatus: {
    userId: "eups.userId",
    orgId: "eups.orgId",
    eventId: "eups.eventId",
    name: "eups.name",
    email: "eups.email",
    balance: "eups.balance",
    participationStatus: "eups.participationStatus",
    paymentStatus: "eups.paymentStatus",
  },
  documents: {
    orgId: "d.orgId",
    eventId: "d.eventId",
    documentType: "d.documentType",
    isActive: "d.isActive",
    publishedAt: "d.publishedAt",
    deadline: "d.deadline",
  },
  documentSignatures: {
    orgId: "ds.orgId",
    eventId: "ds.eventId",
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
  or: vi.fn((...args: unknown[]) => ({ type: "or", args })),
  sql: vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({
    type: "sql",
    text: strings.join("?"),
    values,
  })),
}));
vi.mock("./client", () => ({ sendEmail }));
vi.mock("./event-windows", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./event-windows")>()),
  listPublishedEventWindows,
}));
vi.mock("../settings/reminder-settings", () => ({ getEnabledReminderTypes }));
vi.mock("../gates/bulk", () => ({ fetchEventMemberReadiness, SHELTER_SETUP_LABEL: "Complete shelter setup" }));
vi.mock("../members/event-requirement-status", () => capability);
const logError = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError }));
vi.mock("@playa-os/shared", () => ({
  orgOrigin: (slug: string) => `https://${slug}.playaos.app`,
}));
vi.mock("./templates/payment-reminder", () => ({ PaymentReminderEmail: () => null }));
vi.mock("./templates/onboarding-reminder", () => ({
  OnboardingReminderEmail: (props: { pendingItems: unknown[] }) => ({ pendingItems: props.pendingItems }),
}));
vi.mock("./templates/document-reminder", () => ({
  DocumentReminderEmail: (props: { reminderType: string }) => ({ reminderType: props.reminderType }),
}));
vi.mock("./templates/generic-reminder", () => ({
  GenericReminderEmail: (props: { actionUrl?: string }) => ({ actionUrl: props.actionUrl }),
}));

const { claimReminderSend, isoWeekKey, listOpenReminderEvents, runEventMemberReminders, runMemberReminders } =
  await import("./send-reminders");

const NOW = new Date("2026-09-16T12:00:00Z");
const BURN = {
  orgId: "org-1",
  slug: "waffles",
  eventId: "event-burn",
  eventName: "Burning Man",
  timezone: "America/Los_Angeles",
};
const REGIONAL = {
  orgId: "org-1",
  slug: "waffles",
  eventId: "event-regional",
  eventName: "Love Burn",
  timezone: "America/Los_Angeles",
};
const window = (event: typeof BURN, windowStart: string, windowEnd: string) => ({
  ...event,
  windowStart,
  windowEnd,
});

/** Pull the value compared against `column` anywhere in a mocked drizzle filter tree. */
function eqValue(filter: unknown, column: string): unknown {
  if (!filter || typeof filter !== "object") return undefined;
  const node = filter as { type?: string; left?: unknown; right?: unknown; args?: unknown[] };
  if (node.type === "eq" && node.left === column) return node.right;
  for (const arg of node.args ?? []) {
    const found = eqValue(arg, column);
    if (found !== undefined) return found;
  }
  return undefined;
}

const unpaid = (userId: string) => ({
  userId,
  name: "Ada Lovelace",
  email: `${userId}@example.com`,
  balance: "42.50",
  status: "active",
});

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.ledger.clear();
  dbMock.conflictConfigs.length = 0;
  dbMock.setRows(() => []);
  sendEmail.mockResolvedValue({ success: true });
  getEnabledReminderTypes.mockResolvedValue(new Set(["payment"]));
  fetchEventMemberReadiness.mockResolvedValue([]);
  listPublishedEventWindows.mockResolvedValue([]);
  capability.loadEventCapabilityContext.mockResolvedValue({ org: {}, event: {} });
  capability.isEventCampLogisticsEnabled.mockReturnValue(true);
});

describe("isoWeekKey", () => {
  it("formats an ISO week string", () => {
    expect(isoWeekKey(NOW)).toMatch(/^2026-W\d{2}$/);
  });

  it("uses the UTC calendar day so local TZ cannot shift the week key", () => {
    // 2026-01-01 00:30 UTC is still 2025-12-31 in US timezones if local getters are used.
    expect(isoWeekKey(new Date("2026-01-01T00:30:00Z"))).toBe("2026-W01");
  });
});

describe("claimReminderSend", () => {
  const key = { orgId: "org-1", eventId: "event-burn", type: "payment" as const, profileId: "p1", isoWeek: "2026-W38" };

  it("claims once per (org, event, type, profile, week) and targets the event unique index", async () => {
    await expect(claimReminderSend(key)).resolves.toBe(true);
    await expect(claimReminderSend(key)).resolves.toBe(false);
    expect(dbMock.insertChain.values).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-burn" }));
    expect(dbMock.conflictConfigs[0]).toEqual({
      target: ["rs.orgId", "rs.eventId", "rs.type", "rs.profileId", "rs.isoWeek"],
      where: expect.objectContaining({ text: "event_id IS NOT NULL" }),
    });
  });

  it("does not let another event's claim in the same week block this one", async () => {
    await expect(claimReminderSend(key)).resolves.toBe(true);
    await expect(claimReminderSend({ ...key, eventId: "event-regional" })).resolves.toBe(true);
  });
});

describe("runEventMemberReminders", () => {
  it("sends payment reminders from the event balance view, scoped by org and event", async () => {
    dbMock.setRows(() => [unpaid("p1")]);

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(stats).toMatchObject({ orgId: "org-1", eventId: "event-burn", sent: 1, claimed: 1 });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "p1@example.com",
        emailType: "payment_reminder",
        orgId: "org-1",
        memberId: "p1",
        subject: "Payment Reminder: $42.50 due (Burning Man)",
      }),
    );
    const filter = dbMock.selectWhere.mock.calls[0]?.[0];
    expect(eqValue(filter, "eups.orgId")).toBe("org-1");
    expect(eqValue(filter, "eups.eventId")).toBe("event-burn");
    expect(JSON.stringify(filter)).not.toContain("year");
    expect(dbMock.innerJoin).toHaveBeenCalledWith(expect.anything(), {
      type: "and",
      args: [
        { type: "eq", left: "p.id", right: "eups.userId" },
        { type: "eq", left: "p.orgId", right: "org-1" },
      ],
    });
  });

  it("skips the send when this event already claimed the week", async () => {
    dbMock.setRows(() => [unpaid("p1")]);
    await runEventMemberReminders(BURN, { now: NOW });
    sendEmail.mockClear();

    const retry = await runEventMemberReminders(BURN, { now: NOW });

    expect(sendEmail).not.toHaveBeenCalled();
    expect(retry).toMatchObject({ sent: 0, claimed: 0, skipped: 1 });
  });

  it("keeps the ledger claim when sendEmail returns success:false", async () => {
    sendEmail.mockResolvedValueOnce({ success: false, error: "Queue error" });
    dbMock.setRows(() => [unpaid("p1")]);

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(stats).toMatchObject({ claimed: 1, sent: 0 });
    expect(dbMock.delete).not.toHaveBeenCalled();
  });

  it("classifies a payment send as the readiness chase or the payment_balance nudge (PLA-1227)", async () => {
    dbMock.setRows(() => [unpaid("p1"), unpaid("p2")]);
    // p1 still has base dues incomplete in readiness; p2 paid the base (sliding scale) but owes a balance.
    fetchEventMemberReadiness.mockResolvedValue([
      {
        id: "p1",
        gateResults: {
          active: { requirements: [{ id: "dues", label: "Camp dues paid", status: "incomplete" }] },
          profile: { requirements: [] },
          shift: { requirements: [] },
          shelter: { requirements: [] },
          admin: { requirements: [] },
          overallReadiness: 50,
        },
      },
    ]);

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(stats.sent).toBe(2);
    expect(stats.nudges).toEqual({ payment: 1, payment_balance: 1 });
  });

  it("fails the bound types closed and tags the readiness failure for Sentry", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["payment", "documents"]));
    dbMock.setRows(() => [unpaid("p1")]);
    dbMock.query.documents.findMany.mockResolvedValue([{ id: "doc-1", name: "Waiver", deadline: "2026-09-18" }]);
    fetchEventMemberReadiness.mockRejectedValue(new Error("readiness down"));

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(stats).toMatchObject({ sent: 0, typeErrors: 2 });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({
        tags: { job: "member-reminders", orgId: "org-1", eventId: "event-burn", reminderType: "payment" },
      }),
    );
  });

  it("loads readiness once per event however many reminder types run", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["payment", "onboarding", "logistics_undecided"]));

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(stats.typeErrors).toBe(0);
    expect(fetchEventMemberReadiness).toHaveBeenCalledTimes(1);
  });

  it("classifies logistics sends missing only bike or cook/clean as exempt nudges", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["logistics_undecided"]));
    const row = (userId: string, extra: Record<string, unknown>) => ({
      userId,
      name: "Ada",
      email: `${userId}@example.com`,
      transportMode: "car",
      arrivalDate: "2026-08-28",
      departureDate: "2026-09-08",
      wantsBikeRental: false,
      cookOrCleanPreference: "cook",
      ...extra,
    });
    dbMock.setRows(() => [row("bike", { wantsBikeRental: null }), row("cook", { cookOrCleanPreference: null })]);

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(stats.nudges).toEqual({ logistics_bike_rental: 1, logistics_cook_clean: 1 });
  });

  it("reads onboarding readiness for the event, not an active year", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["onboarding"]));

    await runEventMemberReminders(BURN, { now: NOW });

    expect(fetchEventMemberReadiness).toHaveBeenCalledWith("org-1", "event-burn");
  });

  it("links onboarding items absolutely on the org host with the event selected", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["onboarding"]));
    fetchEventMemberReadiness.mockResolvedValue([
      {
        id: "p1",
        name: "Ada",
        email: "ada@example.com",
        readinessPercent: 50,
        gateResults: {
          active: { requirements: [{ label: "Sign waiver", status: "incomplete", actionUrl: "/member/documents" }] },
          profile: { requirements: [{ label: "Phone", status: "incomplete" }] },
          shift: { requirements: [] },
          shelter: { requirements: [] },
          admin: { requirements: [] },
        },
        eventRequirements: [],
      },
    ]);

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(stats.sent).toBe(1);
    expect(sendEmail.mock.calls[0]?.[0].react.pendingItems).toEqual([
      expect.objectContaining({
        title: "Sign waiver",
        actionUrl: "https://waffles.playaos.app/member/documents?eventId=event-burn",
      }),
      expect.objectContaining({ title: "Phone", actionUrl: undefined }),
    ]);
  });

  const noGates = {
    active: { requirements: [] },
    profile: { requirements: [] },
    shift: { requirements: [] },
    shelter: { requirements: [] },
    admin: { requirements: [] },
  };
  const eventRequirement = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    title: `Req ${id}`,
    description: null,
    completionMode: "self_attest",
    templateVersion: 1,
    completed: false,
    ...overrides,
  });

  it("reminds a member the shelter wizard still blocks, linked to the event", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["onboarding"]));
    fetchEventMemberReadiness.mockResolvedValue([
      {
        id: "p1",
        name: "Ada",
        email: "ada@example.com",
        readinessPercent: 95,
        gateResults: noGates,
        eventRequirements: [],
        shelterSetupPending: true,
      },
    ]);

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(stats.sent).toBe(1);
    expect(sendEmail.mock.calls[0]?.[0].react.pendingItems).toEqual([
      expect.objectContaining({
        title: "Complete shelter setup",
        actionUrl: "https://waffles.playaos.app/member/dashboard?eventId=event-burn",
      }),
    ]);
  });

  it("lists unfinished self-attested event requirements as pending items linked to the event gate", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["onboarding"]));
    fetchEventMemberReadiness.mockResolvedValue([
      {
        id: "p1",
        name: "Ada",
        email: "ada@example.com",
        readinessPercent: 50,
        gateResults: noGates,
        eventRequirements: [
          eventRequirement("open", { description: "Watch the safety video" }),
          eventRequirement("done", { completed: true }),
          eventRequirement("organizer", { completionMode: "admin_confirm" }),
        ],
      },
    ]);

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(stats.sent).toBe(1);
    expect(sendEmail.mock.calls[0]?.[0].react.pendingItems).toEqual([
      {
        title: "Req open",
        description: "Watch the safety video",
        actionUrl: "https://waffles.playaos.app/member/dashboard?eventId=event-burn",
        actionLabel: "Complete requirement",
      },
    ]);
  });

  it("does not email a member whose only unfinished requirement awaits organizer confirmation", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["onboarding"]));
    fetchEventMemberReadiness.mockResolvedValue([
      {
        id: "p1",
        name: "Ada",
        email: "ada@example.com",
        readinessPercent: 90,
        gateResults: noGates,
        eventRequirements: [eventRequirement("organizer", { completionMode: "admin_confirm" })],
      },
    ]);

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(sendEmail).not.toHaveBeenCalled();
    expect(stats).toMatchObject({ sent: 0, claimed: 0, skipped: 1 });
  });

  it("nudges members whose attendance is undecided or unanswered (NULL)", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["attendance_nudge"]));
    dbMock.setRows(() => [{ userId: "p1", name: "Ada", email: "ada@example.com" }]);

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(stats.sent).toBe(1);
    const filter = dbMock.selectWhere.mock.calls[0]?.[0] as { args: unknown[] };
    expect(filter.args).toContainEqual({
      type: "or",
      args: [
        { type: "eq", left: "ep.attendanceResponse", right: "undecided" },
        { type: "isNull", col: "ep.attendanceResponse" },
      ],
    });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        react: { actionUrl: "https://waffles.playaos.app/member/profile?eventId=event-burn" },
      }),
    );
  });

  it("reads logistics from event participation and camp details joined on org and event", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["logistics_undecided"]));
    dbMock.setRows(() => [
      {
        userId: "p1",
        name: "Ada",
        email: "ada@example.com",
        transportMode: null,
        arrivalDate: "2026-08-28",
        departureDate: "2026-09-08",
        wantsBikeRental: false,
        cookOrCleanPreference: "cook",
      },
    ]);

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(stats.sent).toBe(1);
    expect(dbMock.leftJoin).toHaveBeenCalledWith(expect.anything(), {
      type: "and",
      args: [
        { type: "eq", left: "cpd.orgId", right: "org-1" },
        { type: "eq", left: "cpd.eventId", right: "event-burn" },
        { type: "eq", left: "cpd.participationId", right: "ep.id" },
      ],
    });
    const filter = dbMock.selectWhere.mock.calls[0]?.[0];
    expect(eqValue(filter, "ep.orgId")).toBe("org-1");
    expect(eqValue(filter, "ep.eventId")).toBe("event-burn");
    expect(eqValue(filter, "ep.attendanceResponse")).toBe("attending");
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        react: { actionUrl: "https://waffles.playaos.app/member/profile?eventId=event-burn" },
      }),
    );
  });

  it("skips the camp logistics reminder when the event has camp logistics disabled", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["logistics_undecided"]));
    capability.isEventCampLogisticsEnabled.mockReturnValue(false);
    dbMock.setRows(() => [{ userId: "p1", name: "Ada", email: "ada@example.com", transportMode: null }]);

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(capability.loadEventCapabilityContext).toHaveBeenCalledWith("org-1", "event-burn");
    expect(dbMock.select).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(stats).toMatchObject({ sent: 0, claimed: 0, skipped: 0 });
  });

  it("joins photo reminders through attending event participation", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["photo_fullsize"]));
    dbMock.setRows(() => [{ id: "p1", name: "Ada", email: "ada@example.com" }]);

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(stats.sent).toBe(1);
    const join = dbMock.innerJoin.mock.calls[0]?.[1];
    expect(eqValue(join, "ep.profileId")).toBe("p.id");
    expect(eqValue(join, "ep.orgId")).toBe("org-1");
    expect(eqValue(join, "ep.eventId")).toBe("event-burn");
    expect(eqValue(join, "ep.attendanceResponse")).toBe("attending");
    const filters = JSON.stringify(dbMock.selectWhere.mock.calls[0]);
    expect(filters).toContain("p.profilePhotoOriginalPath");
    expect(filters).toContain("org-1");
  });

  it("selects required documents by event", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["documents"]));
    dbMock.query.documents.findMany.mockResolvedValue([]);

    await runEventMemberReminders(BURN, { now: NOW });

    const where = dbMock.query.documents.findMany.mock.calls[0]?.[0]?.where;
    expect(eqValue(where, "d.orgId")).toBe("org-1");
    expect(eqValue(where, "d.eventId")).toBe("event-burn");
    expect(JSON.stringify(where)).not.toContain("year");
  });
});

describe("document reminders", () => {
  it("count only signatures for this event, so a retained legacy signature still gets a reminder", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["documents"]));
    dbMock.query.documents.findMany.mockResolvedValue([{ id: "doc-1", name: "Waiver", deadline: "2026-09-18" }]);
    dbMock.setRows(() => [{ id: "p1", name: "Ada", email: "ada@example.com" }]);
    // The lookup is event-scoped; the legacy NULL-event signature is filtered out by the query.
    dbMock.query.documentSignatures.findMany.mockResolvedValue([]);

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    const where = dbMock.query.documentSignatures.findMany.mock.calls[0]?.[0]?.where;
    expect(eqValue(where, "ds.orgId")).toBe("org-1");
    expect(eqValue(where, "ds.eventId")).toBe("event-burn");
    expect(stats.sent).toBe(1);
  });
});

describe("document reminder pacing", () => {
  it("compares deadlines on the event's local date, not the UTC date", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["documents"]));
    dbMock.query.documents.findMany.mockResolvedValue([{ id: "doc-1", name: "Waiver", deadline: "2026-09-17" }]);
    dbMock.setRows(() => [{ id: "p1", name: "Ada", email: "ada@example.com" }]);
    dbMock.query.documentSignatures.findMany.mockResolvedValue([]);

    // 2026-09-18 03:00 UTC is still 2026-09-17 in Los Angeles: due today, not overdue.
    await runEventMemberReminders(BURN, { now: new Date("2026-09-18T03:00:00Z") });

    expect(sendEmail.mock.calls[0]?.[0].react).toEqual({ reminderType: "1day" });
  });
});

describe("two events in the same ISO week", () => {
  it("send one reminder per event per profile, and a retry sends nothing new", async () => {
    listPublishedEventWindows.mockResolvedValue([
      window(BURN, "2026-08-23", "2026-09-07"),
      window(REGIONAL, "2026-09-17", "2026-09-20"),
    ]);
    // The same member owes dues to both events.
    dbMock.setRows((filter) => (eqValue(filter, "eups.eventId") ? [unpaid("p1")] : []));

    const first = await runMemberReminders({ now: new Date("2026-09-02T12:00:00Z") });

    expect(first).toMatchObject({ orgs: 1, events: 2, sent: 2, claimed: 2 });
    expect(sendEmail.mock.calls.map(([msg]) => msg.subject)).toEqual([
      "Payment Reminder: $42.50 due (Burning Man)",
      "Payment Reminder: $42.50 due (Love Burn)",
    ]);
    expect([...dbMock.ledger].sort()).toEqual([
      "org-1|event-burn|payment|p1|2026-W36",
      "org-1|event-regional|payment|p1|2026-W36",
    ]);

    sendEmail.mockClear();
    const retry = await runMemberReminders({ now: new Date("2026-09-03T18:00:00Z") });

    expect(sendEmail).not.toHaveBeenCalled();
    expect(retry).toMatchObject({ events: 2, sent: 0, claimed: 0, skipped: 2 });
    expect(dbMock.ledger.size).toBe(2);
  });
});

describe("profile-wide reminders across events", () => {
  it("send a photo reminder once per profile per week, however many events are open", async () => {
    listPublishedEventWindows.mockResolvedValue([
      window(BURN, "2026-08-23", "2026-09-07"),
      window(REGIONAL, "2026-09-17", "2026-09-20"),
    ]);
    getEnabledReminderTypes.mockResolvedValue(new Set(["photo_avatar"]));
    dbMock.setRows(() => [{ id: "p1", name: "Ada", email: "ada@example.com" }]);

    const stats = await runMemberReminders({ now: new Date("2026-09-02T12:00:00Z") });

    expect(stats).toMatchObject({ events: 2, sent: 1, claimed: 1, skipped: 1 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0]?.[0].subject).toBe("Upload your photo for the camp directory");
    expect([...dbMock.ledger]).toEqual(["org-1|null|photo_avatar|p1|2026-W36"]);
    expect(dbMock.insertChain.values).toHaveBeenCalledWith(expect.objectContaining({ eventId: null }));
    expect(dbMock.conflictConfigs[0]).toEqual({
      target: ["rs.orgId", "rs.type", "rs.profileId", "rs.isoWeek"],
      where: expect.objectContaining({ text: "event_id IS NULL" }),
    });
  });

  it("releases an aborted profile-wide claim by the eventless key", async () => {
    getEnabledReminderTypes.mockResolvedValue(new Set(["photo_fullsize"]));
    dbMock.setRows(() => [{ id: "p1", name: "Ada", email: "ada@example.com" }]);
    sendEmail.mockRejectedValueOnce(new Error("boom"));

    const stats = await runEventMemberReminders(BURN, { now: NOW });

    expect(stats).toMatchObject({ sent: 0, claimed: 0 });
    const where = dbMock.deleteWhere.mock.calls[0]?.[0] as { args: unknown[] };
    expect(where.args).toContainEqual({ type: "isNull", col: "rs.eventId" });
  });
});

describe("listOpenReminderEvents / runMemberReminders", () => {
  it("keeps upcoming and in-progress published events and drops ones that already ended locally", async () => {
    listPublishedEventWindows.mockResolvedValue([
      window(BURN, "2026-08-23", "2026-09-07"),
      window(REGIONAL, "2026-09-17", "2026-09-20"),
    ]);

    // 2026-09-08 03:00 UTC is still 2026-09-07 in Los Angeles: Burning Man is still open.
    const lastDay = await listOpenReminderEvents(new Date("2026-09-08T03:00:00Z"));
    expect(lastDay.map((event) => event.eventId)).toEqual(["event-burn", "event-regional"]);

    const afterBurn = await listOpenReminderEvents(new Date("2026-09-08T12:00:00Z"));
    expect(afterBurn.map((event) => event.eventId)).toEqual(["event-regional"]);
  });

  it("reports zero work when no event is open", async () => {
    listPublishedEventWindows.mockResolvedValue([window(BURN, "2026-08-23", "2026-09-07")]);

    const stats = await runMemberReminders({ now: new Date("2026-10-01T12:00:00Z") });

    expect(stats).toMatchObject({ orgs: 0, events: 0, sent: 0 });
    expect(getEnabledReminderTypes).not.toHaveBeenCalled();
  });
});
