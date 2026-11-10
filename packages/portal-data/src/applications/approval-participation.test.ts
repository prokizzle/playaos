import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  write: vi.fn(),
  release: vi.fn(),
  mainEvent: null as string | null,
  readEvent: vi.fn(),
  annualRow: [] as Record<string, unknown>[],
  updates: [] as { values: unknown; where: unknown }[],
}));
vi.mock("../participation/write", () => ({ writeParticipation: m.write }));
vi.mock("../participation/member-profile-read", () => ({ readReconciledEventParticipationFields: m.readEvent }));
vi.mock("../participation/event-seats", () => ({
  APPROVAL_CONFIRMS: ["pending", "waitlisted"],
  seatEventOf: async () => m.mainEvent,
}));
vi.mock("../shifts/release-event-seats", () => ({ releaseEventShiftSeats: m.release }));
vi.mock("@playa-os/db/schema", () => ({
  eventParticipations: { orgId: "ep-org", id: "ep-id", status: "ep-status" },
  memberCampYears: {
    orgId: "y-org",
    userId: "y-user",
    year: "y-year",
    ticketStatus: "t",
    isBuildWeek: "b",
    isStrike: "s",
  },
}));
vi.mock("drizzle-orm", () => ({
  and: (...a: unknown[]) => ["and", ...a],
  eq: (...a: unknown[]) => ["eq", ...a],
  inArray: (...a: unknown[]) => ["inArray", ...a],
  sql: (strings: TemplateStringsArray) => strings.join(""),
}));

import { writeApprovalParticipation } from "./approval-participation";

const tx = {
  select: () => ({ from: () => ({ where: () => ({ limit: async () => m.annualRow }) }) }),
  update: () => ({
    set: (values: unknown) => ({
      where: async (where: unknown) => {
        m.updates.push({ values, where });
      },
    }),
  }),
} as never;

const EVENT_INPUT = {
  orgId: "org",
  profileId: "p",
  eventId: "event-a",
  year: 2041,
  ticketStatus: "looking",
  buildAvailable: true,
  strikeAvailable: false,
};

beforeEach(() => {
  m.write.mockReset();
  m.readEvent.mockReset();
  m.release.mockReset();
  m.annualRow = [];
  m.mainEvent = null;
  m.updates.length = 0;
  m.write.mockResolvedValue({
    annualYear: null,
    event: { status: "written", eventId: "event-a", participationId: "part-1", created: true },
  });
});

describe("writeApprovalParticipation (playa-0i3qp.11.5.3)", () => {
  it("creates an approved participation in the application's event with its values", async () => {
    m.readEvent.mockResolvedValue({});
    await writeApprovalParticipation(tx, EVENT_INPUT);
    expect(m.write).toHaveBeenCalledWith(
      tx,
      { orgId: "org", profileId: "p", scope: { eventId: "event-a" } },
      { ticketStatus: "need_ticket", isBuildWeek: true, isStrike: false },
      { create: "approved", deferSeatRelease: true, reconcile: true },
    );
  });

  it("writes an annual application on the year scope", async () => {
    await writeApprovalParticipation(tx, { ...EVENT_INPUT, eventId: null, ticketStatus: "have_ticket" });
    expect(m.write).toHaveBeenCalledWith(
      tx,
      { orgId: "org", profileId: "p", scope: { year: 2041 } },
      { ticketStatus: "have_ticket", isBuildWeek: true, isStrike: false },
      { create: "approved", deferSeatRelease: true, reconcile: true },
    );
    expect(m.readEvent).not.toHaveBeenCalled();
  });

  it("keeps an annual application from overwriting a ticket the main event holds (Copilot #2351)", async () => {
    // The writer mirrors an annual patch onto the main event, so the event's have_ticket counts as set
    // even while the annual row's field is null.
    m.mainEvent = "main-event";
    m.annualRow = [{ ticketStatus: null, isBuildWeek: null, isStrike: null }];
    m.readEvent.mockResolvedValue({ ticketStatus: "have_ticket", isBuildWeek: null, isStrike: null });
    await writeApprovalParticipation(tx, { ...EVENT_INPUT, eventId: null });
    expect(m.readEvent).toHaveBeenCalledWith(tx, { orgId: "org", profileId: "p", eventId: "main-event" });
    expect(m.write.mock.calls[0][2]).toEqual({ isBuildWeek: true, isStrike: false });
  });

  it("fills only the values the member has not set", async () => {
    m.readEvent.mockResolvedValue({ ticketStatus: "have_ticket", isBuildWeek: null, isStrike: true });
    await writeApprovalParticipation(tx, EVENT_INPUT);
    expect(m.write.mock.calls[0][2]).toEqual({ isBuildWeek: true });
  });

  it("confirms only a pending or waitlisted participation, scoped to the org and the written row", async () => {
    m.readEvent.mockResolvedValue({});
    await writeApprovalParticipation(tx, EVENT_INPUT);
    expect(m.updates).toHaveLength(1);
    expect(m.updates[0].values).toMatchObject({ status: "confirmed" });
    expect(m.updates[0].where).toEqual([
      "and",
      ["eq", "ep-org", "org"],
      ["eq", "ep-id", "part-1"],
      // playa-0i3qp.11.59: approval admits a waitlisted applicant too (APPROVAL_CONFIRMS).
      ["inArray", "ep-status", ["pending", "waitlisted"]],
    ]);
  });

  it("keeps a ticket answer carried from the annual row (Copilot #2351)", async () => {
    // The reconciled read already returns the annual have_ticket; the application's looking must not win.
    m.readEvent.mockResolvedValue({ ticketStatus: "have_ticket" });
    await writeApprovalParticipation(tx, EVENT_INPUT);
    expect(m.write.mock.calls[0][2]).toEqual({ isBuildWeek: true, isStrike: false });
  });

  it("releases the member's shift seats only after the status is confirmed", async () => {
    m.readEvent.mockResolvedValue({});
    m.release.mockImplementation(async () => {
      expect(m.updates).toHaveLength(1);
    });
    await writeApprovalParticipation(tx, EVENT_INPUT);
    expect(m.release).toHaveBeenCalledWith(tx, { orgId: "org", eventId: "event-a", profileId: "p" });
  });

  it("touches no status when the writer wrote no event participation", async () => {
    m.write.mockResolvedValue({ annualYear: 2041, event: { status: "skipped", reason: "no_main_event" } });
    await writeApprovalParticipation(tx, { ...EVENT_INPUT, eventId: null });
    expect(m.updates).toHaveLength(0);
  });
});
