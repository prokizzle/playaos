/** The v1 self-profile PATCH on an event refuses what the event cannot hold (ADR-132, playa-0i3qp.11.3.6). */
import { EventReadOnlyError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  write: vi.fn(),
  referrer: vi.fn(),
  member: vi.fn(),
  capability: vi.fn(),
  logistics: vi.fn(),
  notify: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      profiles: { findFirst: (q: { columns: Record<string, boolean> }) => (q.columns.id ? m.referrer() : m.member()) },
    },
  },
}));
vi.mock("../participation/own-profile-write", () => ({
  NOT_REGISTERED_MESSAGE: "not registered",
  writeOwnProfile: m.write,
}));
vi.mock("./event-requirement-status", () => ({
  loadEventCapabilityContext: m.capability,
  isEventCampLogisticsEnabled: m.logistics,
}));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: m.notify }));

const { updateMemberSelfProfileForEvent } = await import("./self-profile-event");

const ORG = "org-1";
const MEMBER = "member-1";
const SCOPE = { eventId: "event-a", year: 2026 };
const update = (input: Parameters<typeof updateMemberSelfProfileForEvent>[3]) =>
  updateMemberSelfProfileForEvent(ORG, MEMBER, SCOPE, input);

beforeEach(() => {
  for (const fn of Object.values(m)) fn.mockReset();
  m.write.mockResolvedValue({ preEdit: { arrivalDate: "2026-08-18" } });
  m.member.mockResolvedValue({ firstName: "Ada", lastName: "L" });
  m.capability.mockResolvedValue({});
  m.logistics.mockReturnValue(true);
});

describe("refusals (400, nothing written)", () => {
  it("refuses attendance history, which is annual", async () => {
    expect(await update({ yearsAttended: [2025] })).toMatchObject({ ok: false, code: "validation" });
    expect(m.write).not.toHaveBeenCalled();
  });

  it("refuses camp details on an event without camp logistics", async () => {
    m.logistics.mockReturnValue(false);
    expect(await update({ campYear: { isStrike: true } })).toMatchObject({
      ok: false,
      error: "This event does not collect camp details",
    });
    expect(m.capability).toHaveBeenCalledWith(ORG, "event-a");
    expect(m.write).not.toHaveBeenCalled();
  });

  it("takes arrival, departure and attendance on any event without loading its capabilities", async () => {
    m.logistics.mockReturnValue(false);
    expect(await update({ campYear: { arrivalDate: "2026-08-20", attendanceResponse: "attending" } })).toMatchObject({
      ok: true,
    });
    expect(m.capability).not.toHaveBeenCalled();
  });

  it("takes arrival and departure times on an event without camp logistics, but still refuses a logistics field", async () => {
    m.logistics.mockReturnValue(false);
    expect(await update({ campYear: { arrivalTime: "morning", departureTime: "evening" } })).toMatchObject({
      ok: true,
    });
    expect(m.capability).not.toHaveBeenCalled();
    expect(m.write).toHaveBeenCalledTimes(1);

    expect(await update({ campYear: { arrivalTime: "morning", isStrike: true } })).toMatchObject({
      ok: false,
      code: "validation",
      error: "This event does not collect camp details",
    });
    expect(m.write).toHaveBeenCalledTimes(1);
  });

  it("refuses an ineligible referrer", async () => {
    m.referrer.mockResolvedValue(undefined);
    const referredByUserId = "44444444-4444-4444-8444-444444444444";
    expect(await update({ profile: { referredByUserId } })).toMatchObject({ ok: false, error: "Invalid referrer" });
    expect(m.write).not.toHaveBeenCalled();
  });

  it("refuses a member with no participation in the event", async () => {
    m.write.mockRejectedValue(new ValidationError("not registered"));
    expect(await update({ campYear: { arrivalDate: "2026-08-20" } })).toMatchObject({
      ok: false,
      code: "validation",
      error: "not registered",
    });
  });
  it("refuses a date that conflicts with the stored opposite date", async () => {
    // Request validation passes a lone arrival date; the writer compares it to the stored departure.
    m.write.mockRejectedValue(
      new ValidationError("Arrival date must be on or before departure date", {
        arrivalDate: "Must be on or before the departure date",
      }),
    );
    expect(await update({ campYear: { arrivalDate: "2026-09-10" } })).toMatchObject({
      ok: false,
      code: "validation",
      error: "Arrival date must be on or before departure date",
    });
    expect(m.notify).not.toHaveBeenCalled();
  });
});

describe("writes", () => {
  it("writes the profile and the event's participation through the shared writer", async () => {
    const result = await update({ profile: { bio: "hi" }, campYear: { arrivalDate: "2026-08-20" } });
    expect(m.write).toHaveBeenCalledWith(
      { orgId: ORG, profileId: MEMBER },
      { eventId: "event-a" },
      { bio: "hi" },
      { arrivalDate: "2026-08-20" },
    );
    expect(result).toEqual({ ok: true, value: { profileId: MEMBER, year: 2026, eventId: "event-a" } });
  });

  it("notifies admins of changed travel values after the write, naming the event", async () => {
    await update({ campYear: { arrivalDate: "2026-08-20" } });
    expect(m.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        memberId: MEMBER,
        memberName: "Ada L",
        changeType: "Travel Details",
        eventId: "event-a",
      }),
    );
  });

  it("does not notify when no travel value changed", async () => {
    await update({ campYear: { arrivalDate: "2026-08-18" } });
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("answers a missing member as not_found", async () => {
    m.write.mockRejectedValue(new NotFoundError("Profile"));
    expect(await update({ profile: { bio: "hi" } })).toMatchObject({ ok: false, code: "not_found" });
  });

  it("lets an archived event's EventReadOnlyError through for the 403", async () => {
    m.write.mockRejectedValue(new EventReadOnlyError("event-a"));
    await expect(update({ campYear: { arrivalDate: "2026-08-20" } })).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(m.notify).not.toHaveBeenCalled();
  });
});
