/** `getAdminMemberDetail` on the annual and event paths (ADR-132). */
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ selfProfile: vi.fn(), readEvent: vi.fn() }));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));
vi.mock("./self-profile", async (original) => ({
  ...(await original<typeof import("./self-profile")>()),
  getMemberSelfProfile: m.selfProfile,
}));
vi.mock("../participation/read", () => ({ readEventParticipationFields: m.readEvent }));

const { getAdminMemberDetail } = await import("./admin-operations");
const { MEMBER_CAMP_YEAR_FIELDS, memberSelfCampYearSchema } = await import("./self-profile");

const annual = { profile: { id: "p1" }, campYear: { year: 2030, arrivalDate: "2030-08-20" }, yearsAttended: [2029] };

beforeEach(() => {
  vi.clearAllMocks();
  m.selfProfile.mockResolvedValue(annual);
});

it("returns the annual row for a year with no event", async () => {
  await expect(getAdminMemberDetail("org-1", "p1", { year: 2030 })).resolves.toBe(annual);
  expect(m.selfProfile).toHaveBeenCalledWith("org-1", "p1", { year: 2030 });
  expect(m.readEvent).not.toHaveBeenCalled();
});

it("replaces campYear with the event's participation under the annual field names", async () => {
  m.readEvent.mockResolvedValue({
    arrivalDate: "2030-08-25",
    attendanceResponse: "attending",
    shelterWizardDone: true,
  });
  const result = await getAdminMemberDetail("org-1", "p1", { year: 2030, eventId: "event-a" });
  expect(m.readEvent).toHaveBeenCalledWith(expect.anything(), { orgId: "org-1", eventId: "event-a", profileId: "p1" });
  expect(result?.campYear).toMatchObject({ year: 2030, arrivalDate: "2030-08-25", attendanceResponse: "attending" });
  // Only the profile response's fields: no event-only column leaks into the shape.
  expect(Object.keys(result?.campYear ?? {}).sort()).toEqual([...MEMBER_CAMP_YEAR_FIELDS, "year"].sort());
  expect(result?.yearsAttended).toEqual([2029]);
});

it("reads an event value outside the annual contract as null, so the response schema accepts it", async () => {
  // Event columns are free text; the annual contract takes HH:MM times and a fixed time-of-day enum.
  m.readEvent.mockResolvedValue({
    burnerBusArrivalTime: "around noon",
    burnerAirDepartureTime: "14:30",
    arrivalTime: "late night",
    departureTime: "morning",
  });
  const result = await getAdminMemberDetail("org-1", "p1", { year: 2030, eventId: "event-a" });
  expect(result?.campYear).toMatchObject({
    burnerBusArrivalTime: null,
    burnerAirDepartureTime: "14:30",
    arrivalTime: null,
    departureTime: "morning",
  });
  expect(memberSelfCampYearSchema.safeParse(result?.campYear).success).toBe(true);
});

it("returns a null campYear when the member has no participation in the event", async () => {
  m.readEvent.mockResolvedValue(null);
  const result = await getAdminMemberDetail("org-1", "p1", { year: 2030, eventId: "event-a" });
  expect(result?.campYear).toBeNull();
});

it("returns null for an unknown member without reading the event", async () => {
  m.selfProfile.mockResolvedValue(null);
  await expect(getAdminMemberDetail("org-1", "p1", { year: 2030, eventId: "event-a" })).resolves.toBeNull();
  expect(m.readEvent).not.toHaveBeenCalled();
});
