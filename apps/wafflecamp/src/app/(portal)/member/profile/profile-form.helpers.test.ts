import { describe, expect, it } from "vitest";

import { buildCampYearPayload, buildProfileFormState, buildProfileUpdatePayload } from "./profile-form.helpers";
import { validateBirthday, validateProfileFormData } from "./profile-form.schema";

describe("profile form helpers", () => {
  it("builds display-safe form state from nullable profile fields", () => {
    const state = buildProfileFormState({
      first_name: null,
      last_name: "Doe",
      birthday: null,
      attendance_response: null,
      is_build_week: null,
      burner_air_arrival_date: "2026-08-30",
      private_plane_departure_time: "11:30",
      dietary_restrictions: null,
      social_media: { instagram: "@waffles", twitter: null },
      directory_name_display: null,
    });

    expect(state).toEqual(
      expect.objectContaining({
        first_name: "",
        last_name: "Doe",
        birthday: "",
        // Null attendance stays undefined so updateProfile doesn't silently
        // persist "undecided" on a save that touches an unrelated field.
        attendance_response: undefined,
        is_build_week: false,
        burner_air_arrival_date: "2026-08-30",
        private_plane_departure_time: "11:30",
        dietary_restrictions: [],
        directory_name_display: "name",
      }),
    );
    expect(state.social_media).toEqual({ instagram: "@waffles", twitter: "", tiktok: "", facebook: "" });
  });

  it("maps form values to profile and camp-year payloads", () => {
    const data = buildProfileFormState({
      first_name: "Jane",
      last_name: "Doe",
      phone: "",
      birthday: "1990-01-15",
      attendance_response: "attending",
      transport_mode: "unsure",
      departure_transport_mode: "burner_air",
      burner_air_departure_date: "2026-09-01",
      show_socials_in_directory: true,
      social_media: { instagram: "@jane" },
    });

    expect(buildProfileUpdatePayload(data)).toEqual(
      expect.objectContaining({
        first_name: "Jane",
        last_name: "Doe",
        phone: null,
        birthday: "1990-01-15",
        show_socials_in_directory: true,
      }),
    );
    expect(buildCampYearPayload(data)).toEqual(
      expect.objectContaining({
        attendance_response: "attending",
        transport_mode: null,
        departure_transport_mode: "burner_air",
        burner_air_departure_date: "2026-09-01",
      }),
    );
  });

  it("validates birthday format independently from the form screen", () => {
    expect(validateBirthday("").success).toBe(true);
    expect(validateBirthday("1990-01-15").success).toBe(true);
    expect(validateBirthday("01/15/1990").success).toBe(false);
  });

  it("surfaces birthday validation through full profile validation", () => {
    const result = validateProfileFormData({ first_name: "Jane", last_name: "Doe", birthday: "not-a-date" });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].message).toBe("Birthday must be a valid date (YYYY-MM-DD)");
    }
  });

  it("validates travel date fields as YYYY-MM-DD dates", () => {
    const valid = validateProfileFormData({
      first_name: "Jane",
      last_name: "Doe",
      arrival_date: "2026-08-30",
      burner_bus_departure_date: "",
    });
    const invalid = validateProfileFormData({ first_name: "Jane", last_name: "Doe", arrival_date: "08/30/2026" });

    expect(valid.success).toBe(true);
    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      expect(invalid.error.issues[0].message).toBe("Date must be in YYYY-MM-DD format");
    }
  });
});
