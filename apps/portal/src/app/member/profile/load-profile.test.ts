/** The profile page reads the scope it rendered, never the clock (ADR-132). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { eventScopeFixture } from "@/__tests__/event-scope-fixture";

const m = vi.hoisted(() => ({
  findProfile: vi.fn(),
  yearsAttended: vi.fn(),
  readEvent: vi.fn(),
  readYear: vi.fn(),
  loadCapability: vi.fn(),
  logisticsEnabled: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { profiles: { findFirst: (...args: unknown[]) => m.findProfile(...args) } } },
}));
vi.mock("@playa-os/portal-data/queries/camp-years", () => ({ getYearsAttended: m.yearsAttended }));
vi.mock("@playa-os/portal-data/participation/member-profile-read", () => ({
  readMemberEventParticipationFields: m.readEvent,
  readMemberYearParticipationFields: m.readYear,
}));
vi.mock("@playa-os/portal-data/members/event-requirement-status", () => ({
  loadEventCapabilityContext: m.loadCapability,
  isEventCampLogisticsEnabled: m.logisticsEnabled,
}));

const { loadProfileForScope } = await import("./load-profile");
const { profileToFormData } = await import("./profile-transforms");

const ctx = { orgId: "org-1", profileId: "member-1" };
const profileRow = { id: "member-1", orgId: "org-1", firstName: "Ada", lastName: "L", name: "Ada L" };
// The event starts in 2027 but its legacy camp year is 2026: the scope's year decides.
const mainEvent = eventScopeFixture({ id: "event-main", name: "Main Burn", startDate: "2027-08-24" }, 2026);

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2031-03-01T12:00:00Z"));
  m.findProfile.mockReset().mockResolvedValue(profileRow);
  m.yearsAttended.mockReset().mockResolvedValue([2024, 2025]);
  m.readEvent.mockReset().mockResolvedValue(null);
  m.readYear.mockReset().mockResolvedValue(null);
  m.loadCapability.mockReset().mockResolvedValue({ org: {}, event: {} });
  m.logisticsEnabled.mockReset().mockReturnValue(true);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("loadProfileForScope", () => {
  it("overlays the rendered event's participation, read for the scope's year", async () => {
    // Arrange
    m.readEvent.mockResolvedValue({ attendanceResponse: "attending", arrivalDate: "2026-08-24", transportMode: "rv" });

    // Act
    const profile = await loadProfileForScope(ctx, mainEvent);

    // Assert
    expect(m.readEvent).toHaveBeenCalledWith({ orgId: "org-1", eventId: "event-main", profileId: "member-1" }, 2026);
    expect(m.readYear).not.toHaveBeenCalled();
    expect(profile).toMatchObject({
      id: "member-1",
      attendance_response: "attending",
      is_attending_this_year: true,
      arrival_date: "2026-08-24",
      transport_mode: "rv",
      event_name: "Main Burn",
      camp_logistics_enabled: true,
      years_attended: [2024, 2025],
    });
  });

  it("reports the event's camp-logistics capability", async () => {
    // Arrange
    m.logisticsEnabled.mockReturnValue(false);

    // Act
    const profile = await loadProfileForScope(ctx, mainEvent);

    // Assert
    expect(m.loadCapability).toHaveBeenCalledWith("org-1", "event-main");
    expect(profile?.camp_logistics_enabled).toBe(false);
  });

  it("reads the annual row for the scope's year, not the clock's", async () => {
    // Arrange
    m.readYear.mockResolvedValue({ arrivalDate: "2026-08-25", wantsBikeRental: false });

    // Act
    const profile = await loadProfileForScope(ctx, { kind: "annual", year: 2026 });

    // Assert
    expect(m.readYear).toHaveBeenCalledWith({ orgId: "org-1", profileId: "member-1", year: 2026 });
    expect(m.readEvent).not.toHaveBeenCalled();
    expect(profile).toMatchObject({ arrival_date: "2026-08-25", wants_bike_rental: false });
    expect(profile).not.toHaveProperty("event_name");
  });

  it("keeps a main-event value the reader carried from the annual row through to the form", async () => {
    // Arrange: the reader has applied the mirror's winner rule; the value exists only on the annual row.
    m.readEvent.mockResolvedValue({ burnerAirArrivalDate: "2026-08-22", burnerAirArrivalTime: "09:30:00" });

    // Act
    const profile = await loadProfileForScope(ctx, mainEvent);

    // Assert
    expect(profile).not.toBeNull();
    if (!profile) return;
    expect(profileToFormData(profile)).toMatchObject({
      burner_air_arrival_date: "2026-08-22",
      burner_air_arrival_time: "09:30:00",
    });
  });

  it("returns null when the profile is not in the org", async () => {
    // Arrange
    m.findProfile.mockResolvedValue(undefined);

    // Act
    const profile = await loadProfileForScope(ctx, mainEvent);

    // Assert
    expect(profile).toBeNull();
    expect(m.readEvent).not.toHaveBeenCalled();
  });
});
