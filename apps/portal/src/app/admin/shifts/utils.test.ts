import { describe, expect, it } from "vitest";

import {
  checkResponsibleAdultRequirement,
  checkShiftOverlap,
  getCapabilityBadges,
  getDietaryBadges,
  getEventMarkers,
  getMemberShiftQuotaStatus,
  getShiftCoverageStatus,
  validateShiftAssignment,
} from "./utils";

describe("validateShiftAssignment", () => {
  it("returns valid when no travel dates are set", () => {
    const result = validateShiftAssignment("2025-08-28", {
      arrival_date: null,
      departure_date: null,
    });
    expect(result).toEqual({ valid: true });
  });

  it("returns valid when shift is within travel dates", () => {
    const result = validateShiftAssignment("2025-08-28", {
      arrival_date: "2025-08-25",
      departure_date: "2025-09-02",
    });
    expect(result).toEqual({ valid: true });
  });

  it("returns invalid when member arrives after shift date", () => {
    const result = validateShiftAssignment("2025-08-28", {
      arrival_date: "2025-08-30",
      departure_date: "2025-09-02",
    });
    expect(result).toEqual({
      valid: false,
      error: "Member arrives after this shift date",
    });
  });

  it("returns invalid when member departs before shift date", () => {
    const result = validateShiftAssignment("2025-08-28", {
      arrival_date: "2025-08-25",
      departure_date: "2025-08-27",
    });
    expect(result).toEqual({
      valid: false,
      error: "Member departs before this shift date",
    });
  });

  it("returns valid when shift is on arrival date", () => {
    const result = validateShiftAssignment("2025-08-25", {
      arrival_date: "2025-08-25",
      departure_date: "2025-09-02",
    });
    expect(result).toEqual({ valid: true });
  });

  it("returns valid when shift is on departure date", () => {
    const result = validateShiftAssignment("2025-09-02", {
      arrival_date: "2025-08-25",
      departure_date: "2025-09-02",
    });
    expect(result).toEqual({ valid: true });
  });
});

describe("getMemberShiftQuotaStatus", () => {
  it("has none status when no shifts and no minimum required", () => {
    const result = getMemberShiftQuotaStatus([], 0);
    expect(result).toEqual({
      totalCompleted: 0,
      required: 0,
      isComplete: true,
      status: "none",
      completedShiftTypes: [],
    });
  });

  it("is incomplete when below minimum", () => {
    const signups = [{ shift_type_name: "Kitchen", status: "confirmed" }];
    const result = getMemberShiftQuotaStatus(signups, 2);
    expect(result).toEqual({
      totalCompleted: 1,
      required: 2,
      isComplete: false,
      status: "incomplete",
      completedShiftTypes: [{ typeName: "Kitchen", count: 1 }],
    });
  });

  it("is complete when meeting minimum", () => {
    const signups = [
      { shift_type_name: "Kitchen", status: "confirmed" },
      { shift_type_name: "Gate", status: "confirmed" },
    ];
    const result = getMemberShiftQuotaStatus(signups, 2);
    expect(result).toEqual({
      totalCompleted: 2,
      required: 2,
      isComplete: true,
      status: "complete",
      completedShiftTypes: [
        { typeName: "Gate", count: 1 },
        { typeName: "Kitchen", count: 1 },
      ],
    });
  });

  it("counts multiple signups of same type", () => {
    const signups = [
      { shift_type_name: "Kitchen", status: "confirmed" },
      { shift_type_name: "Kitchen", status: "confirmed" },
    ];
    const result = getMemberShiftQuotaStatus(signups, 2);
    expect(result).toEqual({
      totalCompleted: 2,
      required: 2,
      isComplete: true,
      status: "complete",
      completedShiftTypes: [{ typeName: "Kitchen", count: 2 }],
    });
  });

  // The old test here filtered a "cancelled" status, which the shift_signups CHECK
  // constraint does not allow — it could never occur. These cover the four real
  // statuses instead (PLA-372).

  it("counts completed shifts — the member actually worked them", () => {
    const signups = [
      { shift_type_name: "Kitchen", status: "completed" },
      { shift_type_name: "Gate", status: "confirmed" },
    ];
    const result = getMemberShiftQuotaStatus(signups, 2);
    expect(result).toEqual({
      totalCompleted: 2,
      required: 2,
      isComplete: true,
      status: "complete",
      completedShiftTypes: [
        { typeName: "Gate", count: 1 },
        { typeName: "Kitchen", count: 1 },
      ],
    });
  });

  it("does not count no_show — the member did not work the shift", () => {
    const signups = [
      { shift_type_name: "Kitchen", status: "no_show" },
      { shift_type_name: "Gate", status: "confirmed" },
    ];
    const result = getMemberShiftQuotaStatus(signups, 2);
    expect(result).toEqual({
      totalCompleted: 1,
      required: 2,
      isComplete: false,
      status: "incomplete",
      completedShiftTypes: [{ typeName: "Gate", count: 1 }],
    });
  });

  it("does not count signed_up — self-signup awaiting admin confirmation", () => {
    const signups = [
      { shift_type_name: "Kitchen", status: "signed_up" },
      { shift_type_name: "Gate", status: "confirmed" },
    ];
    const result = getMemberShiftQuotaStatus(signups, 2);
    expect(result).toEqual({
      totalCompleted: 1,
      required: 2,
      isComplete: false,
      status: "incomplete",
      completedShiftTypes: [{ typeName: "Gate", count: 1 }],
    });
  });

  it("a member whose shifts are all completed reaches the quota", () => {
    const signups = [
      { shift_type_name: "Kitchen", status: "completed" },
      { shift_type_name: "Kitchen", status: "completed" },
    ];
    const result = getMemberShiftQuotaStatus(signups, 2);
    expect(result).toMatchObject({ totalCompleted: 2, isComplete: true, status: "complete" });
  });
});

describe("getShiftCoverageStatus", () => {
  it("returns understaffed when signups < max", () => {
    const result = getShiftCoverageStatus(1, 3);
    expect(result).toEqual({
      status: "understaffed",
      signupCount: 1,
      maxSlots: 3,
      gap: 2,
    });
  });

  it("returns full when signups === max", () => {
    const result = getShiftCoverageStatus(3, 3);
    expect(result).toEqual({
      status: "full",
      signupCount: 3,
      maxSlots: 3,
      gap: 0,
    });
  });

  it("returns overstaffed when signups > max", () => {
    const result = getShiftCoverageStatus(4, 3);
    expect(result).toEqual({
      status: "overstaffed",
      signupCount: 4,
      maxSlots: 3,
      gap: -1,
    });
  });
});

describe("checkShiftOverlap", () => {
  it("returns no overlap for different dates", () => {
    const result = checkShiftOverlap({ shift_date: "2025-08-28", start_time: "09:00", end_time: "11:00" }, [
      { shift_date: "2025-08-29", start_time: "09:00", end_time: "11:00" },
    ]);
    expect(result).toEqual({ hasOverlap: false });
  });

  it("returns overlap for same date and overlapping times", () => {
    const result = checkShiftOverlap({ shift_date: "2025-08-28", start_time: "10:00", end_time: "12:00" }, [
      { shift_date: "2025-08-28", start_time: "09:00", end_time: "11:00" },
    ]);
    expect(result).toEqual({
      hasOverlap: true,
      conflictingShift: { shift_date: "2025-08-28", start_time: "09:00", end_time: "11:00" },
    });
  });

  it("allows back-to-back shifts", () => {
    const result = checkShiftOverlap({ shift_date: "2025-08-28", start_time: "11:00", end_time: "13:00" }, [
      { shift_date: "2025-08-28", start_time: "09:00", end_time: "11:00" },
    ]);
    expect(result).toEqual({ hasOverlap: false });
  });
});

describe("checkResponsibleAdultRequirement", () => {
  it("returns hasLead false when no lead assigned", () => {
    const result = checkResponsibleAdultRequirement([
      { role: "volunteer", member_name: "Alice" },
      { role: "grill_master", member_name: "Bob" },
    ]);
    expect(result).toEqual({ hasLead: false, leadName: null });
  });

  it("returns hasLead true with lead name", () => {
    const result = checkResponsibleAdultRequirement([
      { role: "volunteer", member_name: "Alice" },
      { role: "lead", member_name: "Bob" },
    ]);
    expect(result).toEqual({ hasLead: true, leadName: "Bob" });
  });

  it("handles undefined role", () => {
    const result = checkResponsibleAdultRequirement([{ role: undefined as unknown as string, member_name: "Alice" }]);
    expect(result).toEqual({ hasLead: false, leadName: null });
  });
});

describe("getDietaryBadges", () => {
  it("returns empty array for null dietary restrictions", () => {
    const result = getDietaryBadges(null);
    expect(result).toEqual([]);
  });

  it("returns empty array for empty dietary restrictions", () => {
    const result = getDietaryBadges([]);
    expect(result).toEqual([]);
  });

  it("returns vegan badge for vegan restriction", () => {
    const result = getDietaryBadges(["vegan"]);
    expect(result).toContainEqual({ emoji: "", label: "Vegan" });
  });

  it("returns GF badge for gluten-free restriction", () => {
    const result = getDietaryBadges(["gluten-free"]);
    expect(result).toContainEqual({ emoji: "", label: "GF" });
  });

  it("returns GF badge for gluten free (without hyphen)", () => {
    const result = getDietaryBadges(["gluten free"]);
    expect(result).toContainEqual({ emoji: "", label: "GF" });
  });

  it("returns vegetarian badge", () => {
    const result = getDietaryBadges(["vegetarian"]);
    expect(result).toContainEqual({ emoji: "", label: "Vegetarian" });
  });

  it("returns multiple badges for multiple restrictions", () => {
    const result = getDietaryBadges(["vegan", "gluten-free"]);
    expect(result).toHaveLength(2);
    expect(result).toContainEqual({ emoji: "", label: "Vegan" });
    expect(result).toContainEqual({ emoji: "", label: "GF" });
  });

  it("handles case-insensitive matching", () => {
    const result = getDietaryBadges(["VEGAN", "Gluten-Free"]);
    expect(result).toHaveLength(2);
    expect(result).toContainEqual({ emoji: "", label: "Vegan" });
    expect(result).toContainEqual({ emoji: "", label: "GF" });
  });

  it("returns generic badge for unknown restrictions", () => {
    const result = getDietaryBadges(["nut allergy"]);
    expect(result).toContainEqual({ emoji: "", label: "nut allergy" });
  });
});

describe("getEventMarkers", () => {
  const testEvents = [
    { date: "2025-08-25", title: "Build Week Starts", category: "build" },
    { date: "2025-08-28", title: "Waffolympics", category: "event" },
    { date: "2025-08-30", title: "Fancy Dinner", category: "event" },
    { date: "2025-09-01", title: "Burn Night", category: "event" },
    { date: "2025-09-02", title: "Strike Begins", category: "strike" },
  ];

  it("returns empty array when no events on date", () => {
    const result = getEventMarkers("2025-08-26", testEvents);
    expect(result).toEqual([]);
  });

  it("returns event marker for matching date", () => {
    const result = getEventMarkers("2025-08-28", testEvents);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      emoji: "",
      title: "Waffolympics",
      category: "event",
    });
  });

  it("returns build week marker", () => {
    const result = getEventMarkers("2025-08-25", testEvents);
    expect(result).toContainEqual({
      emoji: "",
      title: "Build Week Starts",
      category: "build",
    });
  });

  it("returns strike marker", () => {
    const result = getEventMarkers("2025-09-02", testEvents);
    expect(result).toContainEqual({
      emoji: "",
      title: "Strike Begins",
      category: "strike",
    });
  });

  it("returns marker for Fancy Dinner", () => {
    const result = getEventMarkers("2025-08-30", testEvents);
    expect(result).toContainEqual({
      emoji: "",
      title: "Fancy Dinner",
      category: "event",
    });
  });

  it("handles multiple events on same date", () => {
    const multiEvents = [
      { date: "2025-08-28", title: "Morning Event", category: "event" },
      { date: "2025-08-28", title: "Evening Event", category: "event" },
    ];
    const result = getEventMarkers("2025-08-28", multiEvents);
    expect(result).toHaveLength(2);
  });

  it("handles empty events array", () => {
    const result = getEventMarkers("2025-08-28", []);
    expect(result).toEqual([]);
  });

  it("returns marker for event with no matching category or title keyword", () => {
    const result = getEventMarkers("2025-08-27", [{ date: "2025-08-27", title: "General Meetup", category: "event" }]);
    expect(result).toContainEqual({
      emoji: "",
      title: "General Meetup",
      category: "event",
    });
  });
});

describe("getCapabilityBadges", () => {
  it("returns empty array for null capabilities", () => {
    const result = getCapabilityBadges(null);
    expect(result).toEqual([]);
  });

  it("returns empty array for empty capabilities", () => {
    const result = getCapabilityBadges([]);
    expect(result).toEqual([]);
  });

  it("returns lead badge for lead capability", () => {
    const result = getCapabilityBadges(["lead"]);
    expect(result).toContainEqual({ emoji: "", label: "Lead", capability: "lead" });
  });

  it("returns grill badge for grill_master capability", () => {
    const result = getCapabilityBadges(["grill_master"]);
    expect(result).toContainEqual({ emoji: "", label: "Grill", capability: "grill_master" });
  });

  it("returns batter badge for batter_maker capability", () => {
    const result = getCapabilityBadges(["batter_maker"]);
    expect(result).toContainEqual({ emoji: "", label: "Batter", capability: "batter_maker" });
  });

  it("returns DJ badge for dj capability", () => {
    const result = getCapabilityBadges(["dj"]);
    expect(result).toContainEqual({ emoji: "", label: "DJ", capability: "dj" });
  });

  it("returns fluffer badge for fluffer capability", () => {
    const result = getCapabilityBadges(["fluffer"]);
    expect(result).toContainEqual({ emoji: "", label: "Fluffer", capability: "fluffer" });
  });

  it("returns multiple badges for multiple capabilities", () => {
    const result = getCapabilityBadges(["lead", "grill_master", "dj"]);
    expect(result).toHaveLength(3);
    expect(result).toContainEqual({ emoji: "", label: "Lead", capability: "lead" });
    expect(result).toContainEqual({ emoji: "", label: "Grill", capability: "grill_master" });
    expect(result).toContainEqual({ emoji: "", label: "DJ", capability: "dj" });
  });

  it("handles case-insensitive matching", () => {
    const result = getCapabilityBadges(["LEAD", "DJ"]);
    expect(result).toHaveLength(2);
    expect(result).toContainEqual({ emoji: "", label: "Lead", capability: "lead" });
    expect(result).toContainEqual({ emoji: "", label: "DJ", capability: "dj" });
  });

  it("ignores unknown capabilities", () => {
    const result = getCapabilityBadges(["lead", "unknown_role"]);
    expect(result).toHaveLength(1);
    expect(result).toContainEqual({ emoji: "", label: "Lead", capability: "lead" });
  });
});

describe("validateShiftAssignment – additional edge cases", () => {
  it("validates when only arrival_date is set (departure null)", () => {
    const result = validateShiftAssignment("2025-08-25", {
      arrival_date: "2025-08-20",
      departure_date: null,
    });

    expect(result).toEqual({ valid: true });
  });

  it("validates when only departure_date is set (arrival null)", () => {
    const result = validateShiftAssignment("2025-08-25", {
      arrival_date: null,
      departure_date: "2025-09-01",
    });

    expect(result).toEqual({ valid: true });
  });

  it("returns invalid when only arrival_date set and shift before arrival", () => {
    const result = validateShiftAssignment("2025-08-18", {
      arrival_date: "2025-08-20",
      departure_date: null,
    });

    expect(result).toEqual({
      valid: false,
      error: "Member arrives after this shift date",
    });
  });

  it("returns invalid when only departure_date set and shift after departure", () => {
    const result = validateShiftAssignment("2025-09-05", {
      arrival_date: null,
      departure_date: "2025-09-01",
    });

    expect(result).toEqual({
      valid: false,
      error: "Member departs before this shift date",
    });
  });
});
