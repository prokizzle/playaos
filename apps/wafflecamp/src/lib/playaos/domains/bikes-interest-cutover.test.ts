// @vitest-environment node
import type { PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { buildBikesDomain } from "./bikes";

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => {
    throw new Error("LEGACY_PATH");
  },
}));
describe("admin bike interest", () => {
  it("keeps readiness eligibility and contact fields in the legacy UI shape", async () => {
    const adminInterest = vi.fn().mockResolvedValue({
      year: 2026,
      data: [
        {
          userId: "member",
          wantsBikeRental: null,
          bikeTypePreference: null,
          arrivalDate: null,
          attendanceResponse: "attending",
          transportMode: "car",
          shelterWizardDone: true,
          hasConfirmedShelter: true,
          hasUnsignedDocuments: false,
          profiles: {
            name: "Camper",
            email: "camper@test.invalid",
            firstName: "Camp",
            lastName: "Er",
            phone: null,
            emergencyContactName: null,
            emergencyContactPhone: null,
            dietaryRestrictions: [],
            tshirtSize: "M",
            onboardingPasswordDone: true,
          },
        },
      ],
    });
    const domain = buildBikesDomain(() => ({ bikes: { adminInterest } }) as unknown as PlayaOSClient, "playaos");
    const rows = await domain.listInterest(2026);
    expect(rows[0]).toMatchObject({
      user_id: "member",
      wants_bike_rental: null,
      transport_mode: "car",
      has_confirmed_shelter: true,
      has_unsigned_documents: false,
      profiles: { first_name: "Camp", tshirt_size: "M", onboarding_password_done: true },
    });
    expect(adminInterest).toHaveBeenCalledWith({ year: 2026 });
  });
});
