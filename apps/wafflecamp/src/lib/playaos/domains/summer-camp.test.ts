// @vitest-environment node
import type { PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { buildSummerCampDomain } from "./summer-camp";

const event = {
  id: "event",
  name: "Build weekend",
  year: 2026,
  startDate: "2026-07-10",
  endDate: "2026-07-12",
  availableNights: ["2026-07-10"],
  costPerNight: "25",
  foodCostPerPerson: "10",
  description: null,
  itinerary: [{ date: "2026-07-10", label: "Friday", items: [] }],
};
const rsvp = {
  id: "rsvp",
  eventId: "event",
  status: "confirmed",
  nightsAttending: ["2026-07-10"],
  isDayTripOnly: false,
  dietaryRestrictions: null,
  notes: null,
  owesFood: true,
  amountPaid: "20",
};
function setup() {
  const api = {
    listEvents: vi.fn().mockResolvedValue([event]),
    getMyRsvp: vi.fn().mockResolvedValue(rsvp),
    listAttendees: vi.fn().mockResolvedValue([
      {
        profileId: "member",
        nightsAttending: ["2026-07-10"],
        isDayTripOnly: false,
        profile: { name: "Camper", playaName: null, profilePhotoPath: null },
      },
    ]),
    rsvp: vi.fn().mockResolvedValue(rsvp),
    cancelRsvp: vi.fn().mockResolvedValue(rsvp),
  };
  return { api, domain: buildSummerCampDomain(() => ({ summerCamp: api }) as unknown as PlayaOSClient) };
}
describe("member summer-camp facade", () => {
  it("preserves event presentation, RSVP money fields and attendee identities", async () => {
    const { api, domain } = setup();
    const page = await domain.page("member", 2026);
    expect(page.event).toMatchObject({
      id: "event",
      cost_per_night: 25,
      food_cost_per_person: 10,
      itinerary: event.itinerary,
    });
    expect(page.rsvp).toMatchObject({ id: "rsvp", user_id: "member", amount_paid: 20, owes_food: true });
    expect(page.attendees).toEqual([
      {
        user_id: "member",
        nights_attending: ["2026-07-10"],
        is_day_trip_only: false,
        profile: { name: "Camper", playa_name: null, profile_photo_path: null },
      },
    ]);
    expect(api.listAttendees).toHaveBeenCalledWith("event");
  });
  it("rejects another RSVP id without cancelling any event", async () => {
    const { api, domain } = setup();
    await expect(domain.cancel("other-rsvp")).rejects.toThrow(/RSVP/);
    expect(api.cancelRsvp).not.toHaveBeenCalled();
  });
  it("resolves the acting member RSVP id to its event before cancelling", async () => {
    const { api, domain } = setup();
    await domain.cancel("rsvp");
    expect(api.cancelRsvp).toHaveBeenCalledWith("event");
  });
});
