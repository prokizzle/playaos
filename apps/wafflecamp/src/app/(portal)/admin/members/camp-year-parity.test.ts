import { describe, expect, it } from "vitest";

import { buildCampYearPayload } from "@/app/(portal)/member/profile/profile-form.helpers";
import type { ProfileFormData } from "@/app/(portal)/member/profile/profile-form.schema";

/**
 * Drift guard: admin updateProfileFull must keep using buildCampYearPayload so
 * departure transport (and future form fields) cannot silently diverge.
 */
describe("admin camp-year parity drift guard", () => {
  it("buildCampYearPayload includes departure transport fields members can save", () => {
    const data: ProfileFormData = {
      first_name: "A",
      last_name: "B",
      departure_transport_mode: "burner_bus",
      burner_bus_departure_date: "2026-09-01",
      burner_bus_departure_time: "10:00",
      transport_mode: "personal_vehicle",
      container_item_count: 0,
    };

    const payload = buildCampYearPayload(data);

    expect(payload).toMatchObject({
      departure_transport_mode: "burner_bus",
      burner_bus_departure_date: "2026-09-01",
      burner_bus_departure_time: "10:00",
      transport_mode: "personal_vehicle",
    });

    // Required keys for admin/member parity — if this fails, updateProfileFull's shared helper drifted.
    for (const key of [
      "departure_transport_mode",
      "burner_bus_departure_date",
      "burner_bus_departure_time",
      "arrival_date",
      "departure_date",
      "wants_bike_rental",
    ] as const) {
      expect(Object.hasOwn(payload, key)).toBe(true);
    }
  });
});
