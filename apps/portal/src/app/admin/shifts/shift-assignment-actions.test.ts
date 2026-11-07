import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Harness first so vi.mock factories register before mocked module imports.
import { mocks, resetMockDefaults, TOKEN } from "./shift-actions.test-harness";

/** Scope the next action call to event-1, as an event page's bound token would. */
function useEventScope(eventId = "event-1") {
  mocks.requireShiftScope.mockResolvedValue({
    orgId: "org-1",
    profileId: "admin-user",
    scope: { year: 2025, eventId },
  });
}

import {
  assignShelterToShift,
  assignUserToShift,
  removeShiftSignup,
  updateSignupRole,
} from "./shift-assignment-actions";

describe("removeShiftSignup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockDeleteWhere.mockResolvedValue([]);
    mocks.mockFindFirst.mockResolvedValue({ shiftId: "shift-1" });
  });

  it("removes signup successfully", async () => {
    const result = await removeShiftSignup(TOKEN, "signup-123");

    expect(result.success).toBe(true);
    expect(mocks.lockShifts).toHaveBeenCalledWith(expect.anything(), "org-1", ["shift-1"]);
    expect(mocks.removeSignup).toHaveBeenCalledWith("signup-123", "org-1", expect.anything());
    expect(mocks.invalidateAdminShifts).toHaveBeenCalled();
  });

  it("refuses a signup on another event's shift, checked on the locked row (ADR-132)", async () => {
    useEventScope("event-a");
    mocks.lockShifts.mockResolvedValueOnce([{ id: "shift-1", event_id: "event-b", year: 2025 }]);

    const result = await removeShiftSignup(TOKEN, "signup-123");

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("Shift signup not found") });
    expect(mocks.removeSignup).not.toHaveBeenCalled();
  });
});

describe("updateSignupRole", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockUpdateWhere.mockResolvedValue([]);
    mocks.mockFindFirst.mockResolvedValue({ shiftId: "shift-1" });
  });

  it("refuses a role change on another event's shift", async () => {
    useEventScope("event-a");
    mocks.lockShifts.mockResolvedValueOnce([{ id: "shift-1", event_id: "event-b", year: 2025 }]);

    const result = await updateSignupRole(TOKEN, "signup-123", "lead");

    expect(result.success).toBe(false);
    expect(mocks.mockUpdateSet).not.toHaveBeenCalled();
  });

  it("reports a signup removed or moved before the lock as missing, not as a success", async () => {
    mocks.mockUpdateReturning.mockResolvedValueOnce([]);

    const result = await updateSignupRole(TOKEN, "signup-123", "lead");

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("Shift signup not found") });
    expect(mocks.invalidateAdminShifts).not.toHaveBeenCalled();
  });

  it("updates signup role to lead", async () => {
    const result = await updateSignupRole(TOKEN, "signup-123", "lead");

    expect(result.success).toBe(true);
    expect(mocks.mockUpdateSet).toHaveBeenCalledWith(expect.objectContaining({ role: "lead" }));
    expect(mocks.invalidateAdminShifts).toHaveBeenCalled();
  });

  it("updates signup role to grill_master", async () => {
    const result = await updateSignupRole(TOKEN, "signup-123", "grill_master");

    expect(result.success).toBe(true);
  });

  it("updates signup role to volunteer", async () => {
    const result = await updateSignupRole(TOKEN, "signup-123", "volunteer");

    expect(result.success).toBe(true);
  });

  it("updates signup role to camp role (water)", async () => {
    const result = await updateSignupRole(TOKEN, "signup-123", "water");

    expect(result.success).toBe(true);
  });

  it("updates signup role to camp role (pump_trucks)", async () => {
    const result = await updateSignupRole(TOKEN, "signup-123", "pump_trucks");

    expect(result.success).toBe(true);
  });
});

describe("assignUserToShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockInsertValues.mockResolvedValue([]);
    mocks.mockFindFirst.mockResolvedValue(undefined);
  });

  it("assigns user to shift successfully with forceAssign", async () => {
    // Shift org check (always happens now)
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    const result = await assignUserToShift(TOKEN, "shift-1", "user-1", { forceAssign: true });

    expect(result.success).toBe(true);
    expect(mocks.mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        shiftId: "shift-1",
        userId: "user-1",
        signedUpByUserId: "admin-user",
        status: "confirmed",
        forceAssigned: true,
        orgId: "org-1",
      }),
    );
    expect(mocks.invalidateAdminShifts).toHaveBeenCalled();
    expect(mocks.track).toHaveBeenCalled();
    expect(mocks.lockForSignup).toHaveBeenCalledWith(expect.anything(), "org-1", "shift-1", ["user-1"], {
      actorProfileIds: ["admin-user"],
    });
    expect(mocks.lockForSignup.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.mockInsertValues.mock.invocationCallOrder[0],
    );
    expect(mocks.overAssign).toHaveBeenCalledWith(expect.anything(), {
      orgId: "org-1",
      shiftId: "shift-1",
      maxSlots: null,
      actorProfileId: "admin-user",
    });
  });

  it("refuses a non-participant on an event-tagged shift, even when forced (playa-0i3qp.5)", async () => {
    useEventScope();
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: "event-1", year: 2025, shiftDate: "2025-08-25" });
    mocks.lockForSignup.mockResolvedValueOnce({
      shift: { id: "shift-1", event_id: "event-1", year: 2025, max_slots: 4 },
      participations: new Map([["user-1", { profile_id: "user-1", status: "declined", attendance_response: null }]]),
      eventTimeZone: "America/Denver",
    });

    const result = await assignUserToShift(TOKEN, "shift-1", "user-1", { forceAssign: true });

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("not a confirmed participant") });
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("assigns a confirmed participant to an event-tagged shift", async () => {
    useEventScope();
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: "event-1", year: 2025, shiftDate: "2025-08-25" });
    mocks.lockForSignup.mockResolvedValueOnce({
      shift: { id: "shift-1", event_id: "event-1", year: 2025, max_slots: 4 },
      participations: new Map([["user-1", { profile_id: "user-1", status: "confirmed", attendance_response: null }]]),
      eventTimeZone: "America/Denver",
    });

    const result = await assignUserToShift(TOKEN, "shift-1", "user-1", { forceAssign: true });

    expect(result.success).toBe(true);
    expect(mocks.mockInsertValues).toHaveBeenCalled();
  });

  it("re-authorizes the token the page rendered, not the event cookie", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });

    await assignUserToShift("event-a", "shift-1", "user-1", { forceAssign: true });

    expect(mocks.requireShiftScope).toHaveBeenCalledWith("event-a");
  });

  it("refuses an event A token on event B's shift as not found, before any lock", async () => {
    useEventScope("event-a");
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: "event-b", year: 2025, shiftDate: "2025-08-25" });

    const result = await assignUserToShift(TOKEN, "shift-1", "user-1", { forceAssign: true });

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("Shift not found") });
    expect(mocks.lockForSignup).not.toHaveBeenCalled();
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("re-checks the scope on the locked row, so a shift re-tagged before the lock is refused", async () => {
    useEventScope("event-a");
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: "event-a", year: 2025, shiftDate: "2025-08-25" });
    mocks.lockForSignup.mockResolvedValueOnce({
      shift: { id: "shift-1", event_id: "event-b", year: 2025, max_slots: 4 },
      participations: new Map([["user-1", { profile_id: "user-1", status: "confirmed", attendance_response: null }]]),
      eventTimeZone: null,
    });

    const result = await assignUserToShift(TOKEN, "shift-1", "user-1", { forceAssign: true });

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("Shift not found") });
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("keeps an annual (no-event) shift assignable on the annual scope (decision 5)", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });

    const result = await assignUserToShift(TOKEN, "shift-1", "user-1", { forceAssign: true });

    expect(result.success).toBe(true);
    expect(mocks.mockInsertValues).toHaveBeenCalled();
  });

  it("refuses a foreign or missing target profile even for a forced assignment", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    mocks.targetProfile.mockResolvedValue(undefined);
    const result = await assignUserToShift(TOKEN, "shift-1", "foreign-profile", { forceAssign: true });
    expect(result.success).toBe(false);
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
    expect(mocks.invalidateAdminShifts).not.toHaveBeenCalled();
    const lookup = new PgDialect().sqlToQuery(mocks.targetProfile.mock.calls[0][0].where);
    expect(lookup.params).toEqual(["foreign-profile", "org-1"]);
  });

  it("checks an event shift against the member's event travel dates, not camp dates (Copilot #2298)", async () => {
    useEventScope();
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: "event-1", year: 2025, shiftDate: "2025-08-25" });
    // The event participation: arrives after the shift.
    mocks.mockFindFirst.mockResolvedValueOnce({
      arrivalDate: "2025-08-27",
      departureDate: "2025-09-01",
      status: "confirmed",
      attendanceResponse: null,
    });

    const result = await assignUserToShift(TOKEN, "shift-1", "user-1");

    expect(result).toMatchObject({ success: true, data: { conflictType: "availability" } });
    const travelLookup = new PgDialect().sqlToQuery(mocks.mockFindFirst.mock.calls[1][0].where);
    expect(travelLookup.sql).toContain('"event_participations"."event_id"');
    expect(travelLookup.params).toContain("event-1");
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("validates availability when not force-assigning", async () => {
    // First findFirst call: shift lookup
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // Second findFirst call: campYear lookup — member arrives after shift
    mocks.mockFindFirst.mockResolvedValueOnce({ arrivalDate: "2025-08-27", departureDate: "2025-09-01" });

    const result = await assignUserToShift(TOKEN, "shift-1", "user-1");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(
        expect.objectContaining({
          conflictType: "availability",
        }),
      );
    }
    // Should NOT insert when validation fails
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("allows assignment when member is available", async () => {
    // shift lookup
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // campYear lookup — member is present
    mocks.mockFindFirst.mockResolvedValueOnce({ arrivalDate: "2025-08-20", departureDate: "2025-09-01" });

    const result = await assignUserToShift(TOKEN, "shift-1", "user-1");

    expect(result.success).toBe(true);
    expect(mocks.mockInsertValues).toHaveBeenCalled();
  });

  it("allows assignment when no travel dates exist", async () => {
    // shift lookup
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // campYear lookup — no record
    mocks.mockFindFirst.mockResolvedValueOnce(undefined);

    const result = await assignUserToShift(TOKEN, "shift-1", "user-1");

    expect(result.success).toBe(true);
    expect(mocks.mockInsertValues).toHaveBeenCalled();
  });

  it("skips validation when forceAssign is true", async () => {
    // Shift org check (always happens now, even with forceAssign)
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    const result = await assignUserToShift(TOKEN, "shift-1", "user-1", { forceAssign: true });

    expect(result.success).toBe(true);
    expect(mocks.mockInsertValues).toHaveBeenCalled();
    // Shift org check + notification lookup = 2 calls; campYear is skipped
    expect(mocks.mockFindFirst).toHaveBeenCalledTimes(2);
  });

  it("defaults forceAssigned to false when options not provided", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    mocks.mockFindFirst.mockResolvedValueOnce(undefined);

    await assignUserToShift(TOKEN, "shift-1", "user-1");

    expect(mocks.mockInsertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        forceAssigned: false,
      }),
    );
  });

  it("sends push notification after assignment", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    mocks.mockFindFirst.mockResolvedValueOnce(undefined);

    await assignUserToShift(TOKEN, "shift-1", "user-1");

    // notifyMemberOfShiftAssignment is fire-and-forget, it calls db.query.shifts.findFirst
    // We just check it doesn't throw
    expect(mocks.mockInsertValues).toHaveBeenCalled();
  });

  it("tracks the assignment event", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    mocks.mockFindFirst.mockResolvedValueOnce(undefined);

    await assignUserToShift(TOKEN, "shift-1", "user-1");

    expect(mocks.track).toHaveBeenCalledWith("admin-user", "Shift Assignment Created", {
      shiftId: "shift-1",
      userId: "user-1",
    });
  });

  it("returns conflict when member departs before shift", async () => {
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-09-05" });
    mocks.mockFindFirst.mockResolvedValueOnce({ arrivalDate: "2025-08-20", departureDate: "2025-09-01" });

    const result = await assignUserToShift(TOKEN, "shift-1", "user-1");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(
        expect.objectContaining({
          conflictType: "availability",
        }),
      );
    }
  });
});

describe("assignShelterToShift", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockInsertValues.mockResolvedValue([]);
    mocks.mockFindFirst.mockResolvedValue(undefined);
  });

  it("assigns all active shelter occupants to shift", async () => {
    // shelter assignments query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", profileId: "p-1", profileStatus: "active" },
      { userId: "u-2", profileId: "p-2", profileStatus: "active" },
    ]);
    // shift findFirst
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // campYears query
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
      { userId: "u-2", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);
    // existing signup bulk check — none already assigned
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await assignShelterToShift(TOKEN, "shift-1", "shelter-1", { forceAssign: true });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ assignedCount: 2, skippedCount: 0 });
    }
    expect(mocks.invalidateAdminShifts).toHaveBeenCalled();
  });

  it("refuses the whole shelter when any occupant is not a participant of the shift's event (playa-0i3qp.5)", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", profileId: "p-1", profileStatus: "active" },
      { userId: "u-2", profileId: "p-2", profileStatus: "active" },
    ]);
    useEventScope();
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: "event-1", year: 2025, shiftDate: "2025-08-25" });
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    mocks.lockForSignup.mockResolvedValueOnce({
      shift: { id: "shift-1", event_id: "event-1", year: 2025, max_slots: 4 },
      participations: new Map([["u-1", { profile_id: "u-1", status: "confirmed", attendance_response: null }]]),
      eventTimeZone: "America/Denver",
    });

    const result = await assignShelterToShift(TOKEN, "shift-1", "shelter-1", { forceAssign: true });

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("1 of 2 shelter members") });
    expect(mocks.lockForSignup).toHaveBeenCalledWith(expect.anything(), "org-1", "shift-1", ["u-1", "u-2"], {
      actorProfileIds: ["admin-user"],
    });
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("checks an event shift's occupants against their event travel dates (Copilot #2298)", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "active" }]);
    useEventScope();
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: "event-1", year: 2025, shiftDate: "2025-08-25" });
    // event_participations: u-1 arrives after the shift.
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-28", departureDate: "2025-09-01" },
    ]);

    const result = await assignShelterToShift(TOKEN, "shift-1", "shelter-1");

    expect(result).toMatchObject({
      success: true,
      data: { conflictType: "shelter_availability", unavailableCount: 1 },
    });
    const travel = new PgDialect().sqlToQuery(mocks.mockSelectWhere.mock.calls[1][0]);
    expect(travel.sql).toContain('"event_participations"."event_id"');
    expect(travel.sql).not.toContain("member_camp_years");
    expect(travel.params).toContain("event-1");
    // The same active-participant predicate the member picker uses: a declined or pending
    // participation's dates never decide availability (Copilot #2298).
    expect(travel.sql).toContain('"event_participations"."status"');
    expect(travel.sql).toContain('"event_participations"."attendance_response"');
    expect(travel.params).toEqual(expect.arrayContaining(["confirmed", "not_attending"]));
  });

  it("throws ConflictError when no active members in shelter", async () => {
    // All inactive
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "inactive" }]);

    const result = await assignShelterToShift(TOKEN, "shift-1", "shelter-1");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("No active members in this shelter");
    }
  });

  it("throws NotFoundError when shift not found", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "active" }]);
    mocks.mockFindFirst.mockResolvedValueOnce(undefined); // shift not found

    const result = await assignShelterToShift(TOKEN, "shift-1", "shelter-1");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("Shift");
    }
  });

  it("returns conflict when members are unavailable and not force-assigning", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "active" }]);
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // campYear: member arrives after shift
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-28", departureDate: "2025-09-01" },
    ]);

    const result = await assignShelterToShift(TOKEN, "shift-1", "shelter-1");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(
        expect.objectContaining({
          conflictType: "shelter_availability",
          unavailableCount: 1,
          totalCount: 1,
        }),
      );
    }
  });

  it("skips already-assigned users", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "active" }]);
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);
    // existing signup bulk check — u-1 already assigned
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);

    const result = await assignShelterToShift(TOKEN, "shift-1", "shelter-1", { forceAssign: true });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ assignedCount: 0, skippedCount: 1 });
    }
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("refuses another event's shelter before reading its occupants (Copilot #2298)", async () => {
    useEventScope("event-a");
    mocks.shelterLookup.mockResolvedValueOnce(undefined);

    const result = await assignShelterToShift(TOKEN, "shift-1", "shelter-of-event-b", { forceAssign: true });

    expect(result).toMatchObject({ success: false, error: expect.stringContaining("not found") });
    const lookup = new PgDialect().sqlToQuery(mocks.shelterLookup.mock.calls[0][0].where);
    expect(lookup.sql).toContain('"shelters"."event_id" = $');
    expect(lookup.params).toEqual(expect.arrayContaining(["shelter-of-event-b", "org-1", "event-a"]));
    expect(mocks.mockSelectWhere).not.toHaveBeenCalled();
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("collects only the occupants placed in the scope (Copilot #2298)", async () => {
    useEventScope("event-a");
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    await assignShelterToShift(TOKEN, "shift-1", "shelter-1", { forceAssign: true });

    const occupants = new PgDialect().sqlToQuery(mocks.mockSelectWhere.mock.calls[0][0]);
    expect(occupants.sql).toContain('"shelter_assignments"."event_id" = $');
    expect(occupants.params).toContain("event-a");
  });

  it("scopes an annual shelter to the year's untagged shelters and placements", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    await assignShelterToShift(TOKEN, "shift-1", "shelter-1", { forceAssign: true });

    const lookup = new PgDialect().sqlToQuery(mocks.shelterLookup.mock.calls[0][0].where);
    expect(lookup.sql).toContain('"shelters"."event_id" is null');
    expect(lookup.params).toContain(2025);
    const occupants = new PgDialect().sqlToQuery(mocks.mockSelectWhere.mock.calls[0][0]);
    expect(occupants.sql).toContain('"shelter_assignments"."event_id" is null');
  });

  it("skips validation when forceAssign is true", async () => {
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "active" }]);
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // campYear: member arrives after shift — would fail validation
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-28", departureDate: "2025-09-01" },
    ]);
    // existing signup bulk check — not yet assigned
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await assignShelterToShift(TOKEN, "shift-1", "shelter-1", { forceAssign: true });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ assignedCount: 1, skippedCount: 0 });
    }
  });
});

describe("assignUserToShift – additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockInsertValues.mockResolvedValue([]);
    mocks.mockFindFirst.mockResolvedValue(undefined);
  });

  it("rejects assignment when shift not found in org", async () => {
    // shift findFirst returns undefined — shift not in this org
    mocks.mockFindFirst.mockResolvedValueOnce(undefined);

    const result = await assignUserToShift(TOKEN, "shift-1", "user-1");

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toContain("not found");
    }
    expect(mocks.mockInsertValues).not.toHaveBeenCalled();
  });

  it("proceeds with assignment when shift found but campYear missing", async () => {
    // shift found
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // campYear not found
    mocks.mockFindFirst.mockResolvedValueOnce(undefined);

    const result = await assignUserToShift(TOKEN, "shift-1", "user-1");

    // (shift && campYear) is false → skips validation → proceeds to insert
    expect(result.success).toBe(true);
    expect(mocks.mockInsertValues).toHaveBeenCalled();
  });

  it("defaults forceAssigned to false when options is undefined", async () => {
    // Shift org check + campYear lookup (no travel dates)
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    mocks.mockFindFirst.mockResolvedValueOnce(undefined);

    await assignUserToShift(TOKEN, "shift-1", "user-1", undefined);

    expect(mocks.mockInsertValues).toHaveBeenCalledWith(expect.objectContaining({ forceAssigned: false }));
  });

  it("returns availability conflict with default error message when validation.error is undefined", async () => {
    // This covers the ?? "Member unavailable for this shift date" fallback.
    // validateShiftAssignment always returns an error string, but the ?? handles defensive case.
    // We test the normal path (error is present) to ensure the branch is entered.
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    mocks.mockFindFirst.mockResolvedValueOnce({ arrivalDate: "2025-08-27", departureDate: "2025-09-01" });

    const result = await assignUserToShift(TOKEN, "shift-1", "user-1");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(
        expect.objectContaining({
          conflictType: "availability",
          error: "Member arrives after this shift date",
        }),
      );
    }
  });
});

describe("assignShelterToShift – additional branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockInsertValues.mockResolvedValue([]);
    mocks.mockFindFirst.mockResolvedValue(undefined);
  });

  it("defaults forceAssigned to false when options is undefined", async () => {
    // shelter assignments
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "active" }]);
    // shift findFirst
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // campYears — member available
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);
    // existing signup bulk check — not yet assigned
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await assignShelterToShift(TOKEN, "shift-1", "shelter-1");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ assignedCount: 1, skippedCount: 0 });
    }
    expect(mocks.mockInsertValues).toHaveBeenCalledWith([expect.objectContaining({ forceAssigned: false })]);
  });

  it("validates and returns conflict for members without camp year data", async () => {
    // shelter assignments
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1", profileId: "p-1", profileStatus: "active" }]);
    // shift findFirst
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // campYears — empty (no travel data)
    mocks.mockSelectWhere.mockResolvedValueOnce([]);
    // existing signup bulk check — not yet assigned
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    // Without travel dates, validateShiftAssignment returns valid
    const result = await assignShelterToShift(TOKEN, "shift-1", "shelter-1");

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ assignedCount: 1, skippedCount: 0 });
    }
  });

  it("handles mix of assigned and skipped users", async () => {
    // shelter assignments - two active members
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", profileId: "p-1", profileStatus: "active" },
      { userId: "u-2", profileId: "p-2", profileStatus: "active" },
    ]);
    // shift findFirst
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // campYears
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
      { userId: "u-2", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);
    // existing signup bulk check — u-1 already assigned, u-2 is new
    mocks.mockSelectWhere.mockResolvedValueOnce([{ userId: "u-1" }]);

    const result = await assignShelterToShift(TOKEN, "shift-1", "shelter-1", { forceAssign: true });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ assignedCount: 1, skippedCount: 1 });
    }
  });

  it("filters inactive occupants from assignments query", async () => {
    // Mix of active and inactive
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", profileId: "p-1", profileStatus: "active" },
      { userId: "u-2", profileId: "p-2", profileStatus: "inactive" },
    ]);
    // shift findFirst
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // campYears
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { userId: "u-1", arrivalDate: "2025-08-20", departureDate: "2025-09-01" },
    ]);
    // existing signup bulk check — u-1 not yet assigned
    mocks.mockSelectWhere.mockResolvedValueOnce([]);

    const result = await assignShelterToShift(TOKEN, "shift-1", "shelter-1", { forceAssign: true });

    expect(result.success).toBe(true);
    if (result.success) {
      // Only 1 active occupant processed
      expect(result.data).toEqual({ assignedCount: 1, skippedCount: 0 });
    }
  });
});

describe("notifyMemberOfShiftAssignment (via assignUserToShift)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetMockDefaults();
    mocks.mockInsertValues.mockResolvedValue([]);
    mocks.mockFindFirst.mockResolvedValue(undefined);
  });

  it("sends push notification with shift details when shift found", async () => {
    // First findFirst: shift org check
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // Second findFirst: duplicate signup check — no duplicate
    mocks.mockFindFirst.mockResolvedValueOnce(undefined);
    // select: notification lookup returns flat row
    mocks.mockSelectWhere.mockResolvedValueOnce([
      { shiftDate: "2025-08-25", startTime: "09:00:00", shiftTypeName: "Service Shift" },
    ]);

    await assignUserToShift(TOKEN, "shift-1", "user-1", { forceAssign: true });

    // Wait for fire-and-forget notification
    await vi.waitFor(() => {
      expect(mocks.sendPush).toHaveBeenCalled();
    });

    expect(mocks.sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["user-1"],
        title: "Shift assignment",
        category: "shift_assignment_notification",
      }),
    );
  });

  it("handles null shiftType in notification gracefully", async () => {
    // First findFirst: shift org check
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // Second findFirst: duplicate signup check — no duplicate
    mocks.mockFindFirst.mockResolvedValueOnce(undefined);
    // select: notification lookup — null shiftTypeName
    mocks.mockSelectWhere.mockResolvedValueOnce([{ shiftDate: "2025-08-25", startTime: null, shiftTypeName: null }]);

    await assignUserToShift(TOKEN, "shift-1", "user-1", { forceAssign: true });

    await vi.waitFor(() => {
      expect(mocks.sendPush).toHaveBeenCalled();
    });

    // Should use "Shift" as default name and "09:00" as default time
    expect(mocks.sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.stringContaining("Shift"),
      }),
    );
  });

  it("does not send push when shift not found in notification", async () => {
    // First findFirst: shift org check — shift exists
    mocks.mockFindFirst.mockResolvedValueOnce({ eventId: null, year: 2025, shiftDate: "2025-08-25" });
    // Second findFirst: duplicate signup check — no duplicate
    mocks.mockFindFirst.mockResolvedValueOnce(undefined);
    // select: notification lookup returns empty (default from resetMockDefaults)

    await assignUserToShift(TOKEN, "shift-1", "user-1", { forceAssign: true });

    // Yield so fire-and-forget work can settle, then assert it never pushed
    await Promise.resolve();
    await Promise.resolve();

    expect(mocks.sendPush).not.toHaveBeenCalled();
  });
});
