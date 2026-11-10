import type { AdminShift, PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import type { ImportantDatesDomain } from "./important-dates";
import { buildShiftsDomain } from "./shifts";
import { getLegacyMemberShiftView } from "./shifts-legacy-member";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("./shifts-legacy-member", () => ({ getLegacyMemberShiftView: vi.fn() }));

const EVENT_2026 = {
  id: "event-2026",
  name: "Burn 2026",
  status: "published" as const,
  startDate: "2026-08-23",
  endDate: "2026-08-31",
  timezone: null,
};
const noEvents = () => ({ list: vi.fn().mockResolvedValue([]) });

it("passes the canonical schedule unchanged and propagates failed reads without legacy fallback", async () => {
  const data = {
    arrivalDate: null,
    departureDate: null,
    shifts: [
      {
        signupId: "mine",
        shiftId: "shift",
        shiftTypeName: "Kitchen",
        shiftDate: "2027-08-25",
        startTime: null,
        endTime: null,
        status: null,
        coworkers: ["Friend"],
      },
    ],
  };
  const memberView = vi.fn().mockResolvedValue(data);
  const client = { shifts: { memberView }, events: noEvents() } as unknown as PlayaOSClient;
  const domain = buildShiftsDomain(() => client, {} as ImportantDatesDomain, "playaos");
  expect(await domain.getMemberSchedule()).toBe(data);
  expect(memberView).toHaveBeenCalledExactlyOnceWith();
  memberView.mockRejectedValue(new Error("Schedule unavailable"));
  await expect(domain.getMemberSchedule()).rejects.toThrow("Schedule unavailable");
  expect(getLegacyMemberShiftView).not.toHaveBeenCalled();
});

it("adapts the explicitly selected legacy schedule without calling the API", async () => {
  vi.mocked(getLegacyMemberShiftView).mockResolvedValue({
    arrivalDate: "2027-08-20",
    departureDate: "2027-09-02",
    shifts: [
      {
        signup_id: "mine",
        shift_id: "shift",
        shift_type_name: "Kitchen",
        shift_date: "2027-08-25",
        start_time: "09:00",
        end_time: "13:00",
        status: "assigned",
        coworkers: ["Friend"],
      },
    ],
  });
  const client = vi.fn();
  const domain = buildShiftsDomain(client, {} as ImportantDatesDomain, "legacy");
  expect(await domain.getMemberSchedule()).toMatchObject({
    arrivalDate: "2027-08-20",
    shifts: [{ signupId: "mine", shiftId: "shift", status: "assigned", coworkers: ["Friend"] }],
  });
  expect(client).not.toHaveBeenCalled();
});

const row: AdminShift = {
  id: "shift-1",
  orgId: "org-1",
  shiftDate: "2026-08-25",
  year: 2026,
  eventId: null,
  startTime: null,
  endTime: null,
  maxSlots: null,
  isPublished: null,
  notes: null,
  shiftType: { id: "type-1", name: "Kitchen", description: null, durationHours: "3.00" },
  shiftSignups: [
    {
      id: "signup-1",
      userId: "member-1",
      status: null,
      role: null,
      forceAssigned: null,
      canceledAt: null,
      waitlistedAt: null,
      member: { id: "member-1", name: null, dietaryRestrictions: null },
    },
  ],
};

describe("shifts domain — PlayaOS backend", () => {
  it("maps planner data, date range, empty types, and assignments into legacy page shapes", async () => {
    const adminTypes = vi.fn().mockResolvedValue([
      { id: "type-1", name: "Kitchen", description: null, durationHours: "3.00" },
      { id: "type-2", name: "Unused", description: "No shifts yet", durationHours: null },
    ]);
    const adminList = vi.fn().mockResolvedValue({ data: [row], nextCursor: null });
    const assignments = vi
      .fn()
      .mockResolvedValue([
        { memberId: "member-1", tagId: "tag-1", tag: { id: "tag-1", name: "Kitchen", color: null } },
      ]);
    const client = {
      shifts: { adminTypes, adminList },
      tags: { assignments },
      events: noEvents(),
    } as unknown as PlayaOSClient;
    const dates = {
      list: vi.fn<ImportantDatesDomain["list"]>().mockResolvedValue([
        { id: "date-2", title: "Event end", description: null, date: "2026-08-27", endDate: null, category: "event" },
        { id: "date-1", title: "Event start", description: null, date: "2026-08-24", endDate: null, category: "event" },
      ]),
    } as unknown as ImportantDatesDomain;
    const domain = buildShiftsDomain(() => client, dates, "playaos");

    await expect(domain.getAdminPageData(2026)).resolves.toEqual({
      eventStartDate: "2026-08-24",
      eventEndDate: "2026-08-27",
      shiftTypes: [
        { id: "type-1", name: "Kitchen", description: null, duration_hours: 3 },
        { id: "type-2", name: "Unused", description: "No shifts yet", duration_hours: 2 },
      ],
      shifts: [
        {
          id: "shift-1",
          shift_date: "2026-08-25",
          start_time: "09:00",
          end_time: "11:00",
          max_slots: 2,
          notes: undefined,
          is_published: false,
          shift_type_name: "Kitchen",
          signups: [
            {
              id: "signup-1",
              user_id: "member-1",
              member_name: "Unknown",
              status: "signed_up",
              role: "volunteer",
              force_assigned: false,
              dietary_restrictions: null,
            },
          ],
        },
      ],
      memberTagsMap: { "member-1": [{ name: "Kitchen", color: "neutral" }] },
    });
    expect(adminList).toHaveBeenCalledWith({ year: 2026, limit: 100, cursor: undefined });
  });

  it("follows shift cursors and includes rows from later pages", async () => {
    const adminList = vi
      .fn()
      .mockResolvedValueOnce({ data: [row], nextCursor: "cursor-2" })
      .mockResolvedValueOnce({ data: [{ ...row, id: "shift-2" }], nextCursor: null });
    const client = {
      shifts: {
        adminTypes: vi.fn().mockResolvedValue([]),
        adminList,
      },
      tags: { assignments: vi.fn().mockResolvedValue([]) },
      events: noEvents(),
    } as unknown as PlayaOSClient;
    const dates = {
      list: vi.fn<ImportantDatesDomain["list"]>().mockResolvedValue([]),
    } as unknown as ImportantDatesDomain;
    const domain = buildShiftsDomain(() => client, dates, "playaos");

    const result = await domain.getAdminPageData(2026);

    expect(result.shifts.map((shift) => shift.id)).toEqual(["shift-1", "shift-2"]);
    expect(adminList).toHaveBeenNthCalledWith(2, { year: 2026, limit: 100, cursor: "cursor-2" });
  });
});

describe("shifts domain — legacy backend", () => {
  it("threads the bound year into the legacy roster, unassigned list and publish", async () => {
    const planner = await import("./shifts-legacy-planner");
    const workflow = await import("./shifts-legacy-workflow");
    const roster = vi.spyOn(planner, "fetchRosterWithQuotas").mockResolvedValue({ roster: [] });
    const unassigned = vi.spyOn(planner, "getUnassignedMembers").mockResolvedValue({} as never);
    const publish = vi
      .spyOn(workflow, "publishShiftAssignments")
      .mockResolvedValue({ success: true, data: { notificationsSent: 0, notificationsFailed: 0, totalMembers: 0 } });
    const configured = vi.fn().mockResolvedValue(2028);
    const domain = buildShiftsDomain(
      () => ({}) as PlayaOSClient,
      { getConfiguredActiveYear: configured } as unknown as ImportantDatesDomain,
      "legacy",
    );

    await domain.fetchRosterWithQuotas(2027);
    await domain.getUnassignedMembers(2027);
    await domain.adminWorkflow({ action: "publish", year: 2027 });
    expect(roster).toHaveBeenCalledWith(2027);
    expect(unassigned).toHaveBeenCalledWith(2027);
    expect(publish).toHaveBeenCalledWith(2027);
    expect(configured).not.toHaveBeenCalled();

    await domain.fetchRosterWithQuotas();
    expect(roster).toHaveBeenLastCalledWith(2028);
    configured.mockResolvedValue(null);
    await expect(domain.getUnassignedMembers()).rejects.toThrow("No active camp year is configured");
    await expect(domain.adminWorkflow({ action: "publish" })).rejects.toThrow("needs the camp year");
    expect(publish).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });

  it("keeps legacy planner queries and page defaults", async () => {
    const types = { data: [{ id: "type-1", name: "Kitchen", description: null, duration_hours: null }] };
    const shifts = {
      data: [
        {
          id: "shift-1",
          shift_date: "2026-08-25",
          start_time: null,
          end_time: null,
          max_slots: null,
          notes: null,
          is_published: null,
          shift_type: { name: "Kitchen" },
          shift_signups: [
            {
              id: "signup-1",
              user_id: "member-1",
              status: null,
              role: null,
              force_assigned: null,
              profile: { name: null, dietary_restrictions: null },
            },
          ],
        },
      ],
    };
    const assignments = { data: [{ user_id: "member-1", tag: { name: "Kitchen", color: null } }] };
    let shiftYearFilter: ReturnType<typeof vi.fn> | undefined;
    const from = vi.fn((table: string) => {
      const eq = vi.fn(() => builder);
      const builder: Record<string, unknown> = {
        select: vi.fn(() => builder),
        eq,
        order: vi.fn(() => Promise.resolve(table === "shift_types" ? types : shifts)),
      };
      if (table === "shifts") shiftYearFilter = eq;
      if (table === "member_tag_assignments") {
        builder.select = vi.fn(() => Promise.resolve(assignments));
      }
      return builder;
    });
    const { createClient } = await import("@/lib/supabase/server");
    vi.mocked(createClient).mockResolvedValue({ from } as never);
    const dates = {
      list: vi.fn<ImportantDatesDomain["list"]>().mockResolvedValue([]),
    } as unknown as ImportantDatesDomain;
    const domain = buildShiftsDomain(() => ({}) as PlayaOSClient, dates, "legacy");

    await expect(domain.getAdminPageData(2026)).resolves.toMatchObject({
      shiftTypes: [{ id: "type-1", duration_hours: 2 }],
      shifts: [{ start_time: "09:00", end_time: "11:00", max_slots: 2, signups: [{ member_name: "Unknown" }] }],
      memberTagsMap: { "member-1": [{ name: "Kitchen", color: "neutral" }] },
    });
    expect(from).toHaveBeenCalledWith("shift_types");
    expect(from).toHaveBeenCalledWith("shifts");
    expect(from).toHaveBeenCalledWith("member_tag_assignments");
    expect(shiftYearFilter).toHaveBeenCalledWith("year", 2026);
  });
});

it("forwards admin writes and self-mobile writes through the SDK", async () => {
  const adminOperation = vi.fn().mockResolvedValue({ id: "new" });
  const adminWorkflow = vi.fn().mockResolvedValue({ assignedCount: 1 });
  const memberAction = vi.fn().mockResolvedValue({ success: true });
  const client = { shifts: { adminOperation, adminWorkflow, memberAction } } as unknown as PlayaOSClient;
  const domain = buildShiftsDomain(() => client, {} as ImportantDatesDomain, "playaos");
  await domain.adminOperation({ action: "delete_shift", id: "shift" });
  await domain.adminWorkflow({ action: "assign_member", shiftId: "shift", memberId: "member", forceAssign: true });
  await domain.memberAction({ action: "cancel", signupId: "mine" });
  expect(adminOperation).toHaveBeenCalledWith({ action: "delete_shift", id: "shift" });
  expect(adminWorkflow).toHaveBeenCalledWith({
    action: "assign_member",
    shiftId: "shift",
    memberId: "member",
    forceAssign: true,
  });
  expect(memberAction).toHaveBeenCalledWith({ action: "cancel", signupId: "mine" }, undefined);
});
it("filters empty shelters and preserves travel eligibility", async () => {
  const shelter = { id: "s", name: "Shelter", shelterType: "tent" };
  const planner = vi.fn().mockResolvedValue({
    year: 2030,
    shelters: [shelter, { ...shelter, id: "empty" }],
    members: [
      {
        id: "late",
        name: "Late",
        email: null,
        dietaryRestrictions: null,
        shiftCapabilities: null,
        arrivalDate: "2030-08-29",
        departureDate: "2030-08-30",
        shelters: [shelter],
      },
    ],
  });
  const domain = buildShiftsDomain(
    () => ({ shifts: { planner }, events: noEvents() }) as unknown as PlayaOSClient,
    {} as ImportantDatesDomain,
    "playaos",
  );
  expect(await domain.getAvailableMembersForShift("2030-08-28")).toEqual({ members: [] });
  const result = await domain.getAvailableSheltersForShift("2030-08-28");
  expect(result.shelters).toHaveLength(1);
  expect(result.shelters?.[0]).toMatchObject({ allAvailable: false, availableCount: 0 });
  expect(planner).toHaveBeenCalledWith({ year: 2030 });
});
it("maps published member view without losing coworkers", async () => {
  const client = {
    events: noEvents(),
    shifts: {
      memberView: vi.fn().mockResolvedValue({
        arrivalDate: "2030-08-25",
        departureDate: "2030-08-30",
        shifts: [
          {
            signupId: "signup",
            shiftId: "shift",
            shiftTypeName: "Dinner",
            shiftDate: "2030-08-28",
            startTime: null,
            endTime: null,
            status: null,
            coworkers: ["Friend"],
          },
        ],
      }),
    },
  } as unknown as PlayaOSClient;
  const domain = buildShiftsDomain(() => client, {} as ImportantDatesDomain, "playaos");
  expect(await domain.getMemberView()).toMatchObject({
    arrivalDate: "2030-08-25",
    shifts: [{ signup_id: "signup", shift_id: "shift", status: "signed_up", coworkers: ["Friend"] }],
  });
});

describe("shifts domain — event scope (ADR-132)", () => {
  const withEvents = (shifts: Record<string, unknown>, events = [EVENT_2026]) =>
    ({
      shifts,
      tags: { assignments: vi.fn().mockResolvedValue([]) },
      events: { list: vi.fn().mockResolvedValue(events) },
    }) as unknown as PlayaOSClient;

  it("lists the admin page by year alone, leaving the event to the API even with a draft-only year", async () => {
    const adminList = vi.fn().mockResolvedValue({ data: [], nextCursor: null });
    const client = withEvents({ adminTypes: vi.fn().mockResolvedValue([]), adminList }, []);
    const dates = {
      list: vi.fn<ImportantDatesDomain["list"]>().mockResolvedValue([]),
    } as unknown as ImportantDatesDomain;
    await buildShiftsDomain(() => client, dates, "playaos").getAdminPageData(2026);
    expect(adminList).toHaveBeenCalledWith({ year: 2026, limit: 100, cursor: undefined });
    expect(client.events.list).not.toHaveBeenCalled();
  });

  it("keeps every row the API returns for the year, whatever event it resolved", async () => {
    const adminList = vi.fn().mockResolvedValue({ data: [{ ...row, eventId: "draft-event" }], nextCursor: null });
    const client = withEvents({ adminTypes: vi.fn().mockResolvedValue([]), adminList });
    const dates = {
      list: vi.fn<ImportantDatesDomain["list"]>().mockResolvedValue([]),
    } as unknown as ImportantDatesDomain;
    const page = await buildShiftsDomain(() => client, dates, "playaos").getAdminPageData(2026);
    expect(page.shifts.map((shift) => shift.id)).toEqual(["shift-1"]);
  });

  it("sends the year of a date-keyed operation's dates and leaves id-keyed ones alone", async () => {
    const adminOperation = vi.fn().mockResolvedValue({});
    const client = withEvents({ adminOperation });
    const domain = buildShiftsDomain(() => client, {} as ImportantDatesDomain, "playaos");
    await domain.adminOperation({ action: "clear_day", date: "2026-08-25" });
    await domain.adminOperation({ action: "copy_day", sourceDate: "2025-08-25", targetDate: "2026-08-26" });
    await domain.adminOperation({ action: "delete_shift", id: "shift" });
    expect(adminOperation).toHaveBeenNthCalledWith(1, { action: "clear_day", date: "2026-08-25", year: 2026 });
    expect(adminOperation).toHaveBeenNthCalledWith(2, {
      action: "copy_day",
      sourceDate: "2025-08-25",
      targetDate: "2026-08-26",
      year: 2026,
    });
    expect(adminOperation).toHaveBeenNthCalledWith(3, { action: "delete_shift", id: "shift" });
    expect(client.events.list).not.toHaveBeenCalled();
  });

  it("publishes with the page year (or no scope) and lets the API resolve the event", async () => {
    const adminWorkflow = vi.fn().mockResolvedValue({ notificationsSent: 1 });
    const client = withEvents({ adminWorkflow }, [EVENT_2026, { ...EVENT_2026, id: "event-2026-b" }]);
    const domain = buildShiftsDomain(() => client, {} as ImportantDatesDomain, "playaos");
    await domain.adminWorkflow({ action: "publish", year: 2026 });
    await domain.adminWorkflow({ action: "publish" });
    expect(adminWorkflow).toHaveBeenNthCalledWith(1, { action: "publish", year: 2026 });
    expect(adminWorkflow).toHaveBeenNthCalledWith(2, { action: "publish" });
    expect(client.events.list).not.toHaveBeenCalled();
  });

  it("leaves member reads without a year to the API's configured camp year", async () => {
    const stale = [{ ...EVENT_2026, id: "event-2025", startDate: "2025-08-24" }];
    const mobile = vi.fn().mockResolvedValue({ shifts: [] });
    const memberView = vi.fn().mockResolvedValue({ arrivalDate: null, departureDate: null, shifts: [] });
    const client = withEvents({ mobile, memberView }, stale);
    const domain = buildShiftsDomain(() => client, {} as ImportantDatesDomain, "playaos");
    await domain.mobile({ type: "available", date: "2026-08-24" });
    await domain.mobile({ type: "available", date: "2026-08-24", year: 2025 });
    await domain.getMemberSchedule();
    await domain.getMemberView();
    expect(mobile).toHaveBeenNthCalledWith(1, { type: "available", date: "2026-08-24" }, undefined);
    expect(mobile).toHaveBeenNthCalledWith(2, { type: "available", date: "2026-08-24", year: 2025 }, undefined);
    expect(memberView).toHaveBeenNthCalledWith(1);
    expect(memberView).toHaveBeenNthCalledWith(2);
    expect(client.events.list).not.toHaveBeenCalled();
  });

  it("reads shelter mates in the target shift's own event and lists that event's shifts", async () => {
    const target = { ...row, eventId: "event-b" };
    const adminList = vi.fn().mockResolvedValue({ data: [target], nextCursor: null });
    const planner = vi.fn().mockResolvedValue({ year: 2026, eventId: "event-b", shelters: [], members: [] });
    const client = withEvents({ adminList, planner });
    await buildShiftsDomain(() => client, {} as ImportantDatesDomain, "playaos").getShelterMatesForShift("shift-1");
    expect(adminList).toHaveBeenNthCalledWith(1, { limit: 100, cursor: undefined });
    expect(planner).toHaveBeenCalledWith({ eventId: "event-b", year: 2026 });
    expect(adminList).toHaveBeenNthCalledWith(2, { eventId: "event-b", year: 2026, limit: 100, cursor: undefined });
    expect(client.events.list).not.toHaveBeenCalled();
  });

  it("lists the roster's shifts in the scope the planner resolved", async () => {
    const adminList = vi.fn().mockResolvedValue({ data: [], nextCursor: null });
    const planner = vi.fn().mockResolvedValue({ year: 2025, eventId: null, shelters: [], members: [] });
    const client = withEvents({ adminList, planner }, []);
    await buildShiftsDomain(() => client, {} as ImportantDatesDomain, "playaos").fetchRosterWithQuotas();
    expect(planner).toHaveBeenCalledWith({});
    expect(adminList).toHaveBeenCalledWith({ year: 2025, limit: 100, cursor: undefined });
  });

  it("reads the roster and unassigned members by the page year and lists the event the planner resolved", async () => {
    const adminList = vi.fn().mockResolvedValue({ data: [], nextCursor: null });
    const planner = vi.fn().mockResolvedValue({ year: 2026, eventId: "draft-event", shelters: [], members: [] });
    const client = withEvents({ adminList, planner }, []);
    const domain = buildShiftsDomain(() => client, {} as ImportantDatesDomain, "playaos");
    await domain.fetchRosterWithQuotas(2026);
    await domain.getUnassignedMembers(2026);
    expect(planner).toHaveBeenNthCalledWith(1, { year: 2026 });
    expect(planner).toHaveBeenNthCalledWith(2, { year: 2026 });
    expect(adminList).toHaveBeenCalledWith({ eventId: "draft-event", year: 2026, limit: 100, cursor: undefined });
    expect(client.events.list).not.toHaveBeenCalled();
  });

  it("sends no roster scope without a year even when the camp has one stale published event", async () => {
    const adminList = vi.fn().mockResolvedValue({ data: [], nextCursor: null });
    const planner = vi.fn().mockResolvedValue({ year: 2026, eventId: null, shelters: [], members: [] });
    const client = withEvents({ adminList, planner }, [{ ...EVENT_2026, id: "event-2025", startDate: "2025-08-24" }]);
    const domain = buildShiftsDomain(() => client, {} as ImportantDatesDomain, "playaos");
    await domain.fetchRosterWithQuotas();
    await domain.getUnassignedMembers();
    expect(planner).toHaveBeenNthCalledWith(1, {});
    expect(planner).toHaveBeenNthCalledWith(2, {});
    expect(client.events.list).not.toHaveBeenCalled();
  });
});
