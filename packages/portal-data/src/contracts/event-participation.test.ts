import { describe, expect, it } from "vitest";

import {
  campParticipationDetailsSchema,
  eventParticipationCreateSchema,
  eventParticipationRoleSchema,
  eventParticipationSchema,
} from "./event-participation";

describe("event participation contracts", () => {
  it("validates registration state separately from attendance intent", () => {
    expect(
      eventParticipationSchema.safeParse({
        eventId: "123e4567-e89b-42d3-a456-426614174000",
        status: "pending",
        attendanceResponse: "attending",
        arrivalDate: "2027-08-20",
        departureDate: "2027-09-01",
        dietaryRestrictions: ["vegetarian"],
      }).success,
    ).toBe(true);
    expect(
      eventParticipationCreateSchema.safeParse({
        eventId: "123e4567-e89b-42d3-a456-426614174000",
        status: "legacy_unknown",
      }).success,
    ).toBe(false);
    expect(
      eventParticipationSchema.safeParse({
        eventId: "123e4567-e89b-42d3-a456-426614174000",
        status: "confirmed",
        attendanceResponse: "attending",
        arrivalDate: "2027-09-01",
        departureDate: "2027-08-20",
        dietaryRestrictions: null,
      }).success,
    ).toBe(false);
    expect(
      eventParticipationSchema.safeParse({
        eventId: "123e4567-e89b-42d3-a456-426614174000",
        status: "legacy_unknown",
        attendanceResponse: null,
        arrivalDate: null,
        departureDate: null,
        dietaryRestrictions: null,
      }).success,
    ).toBe(true);
  });

  it("keeps festival details optional and validates their typed fields", () => {
    expect(
      campParticipationDetailsSchema.safeParse({
        isBuildCrew: true,
        isStrikeCrew: false,
        transportMode: "burner_bus",
        ticketStatus: "have_ticket",
        ticketConfirmationNumber: "AB123",
        vehiclePassStatus: "not_needed",
        vehiclePassConfirmation: null,
        wantsBikeRental: null,
        containerService: "camp shipment",
        containerItemCount: 2,
        containerShippingNotes: null,
      }).success,
    ).toBe(true);
    expect(eventParticipationRoleSchema.safeParse("volunteer").success).toBe(true);
    expect(eventParticipationRoleSchema.safeParse("  ").success).toBe(false);
  });
});
