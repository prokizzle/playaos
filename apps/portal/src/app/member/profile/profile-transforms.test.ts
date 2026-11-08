import { describe, expect, it } from "vitest";

import { makeProfile } from "./profile-test-factory";
import { campYearToProfileFields, profileToFormData, toggleDietaryRestriction } from "./profile-transforms";

describe("campYearToProfileFields", () => {
  it("maps camelCase Drizzle keys to CampYearFields snake_case", () => {
    expect(
      campYearToProfileFields({
        wantsBikeRental: true,
        arrivalDate: "2026-08-24",
        bikeTypePreference: "ebike",
        transportMode: "burner_bus",
        attendanceResponse: "attending",
      }),
    ).toEqual(
      expect.objectContaining({
        wants_bike_rental: true,
        arrival_date: "2026-08-24",
        bike_type_preference: "ebike",
        transport_mode: "burner_bus",
        attendance_response: "attending",
      }),
    );
  });

  it("returns an empty object when there is no camp-year row", () => {
    expect(campYearToProfileFields(null)).toEqual({});
    expect(campYearToProfileFields(undefined)).toEqual({});
  });
});

describe("profileToFormData", () => {
  it("converts a minimal profile to form defaults", () => {
    const profile = makeProfile();
    const formData = profileToFormData(profile);

    expect(formData.first_name).toBe("Jane");
    expect(formData.last_name).toBe("Doe");
    expect(formData.phone).toBe("");
    expect(formData.attendance_response).toBe("undecided");
    expect(formData.directory_name_display).toBe("name");
  });

  it("maps null string fields to empty string", () => {
    const profile = makeProfile({
      phone: null,
      emergencyContactName: null,
      emergencyContactRelationship: null,
      emergencyContactPhone: null,
      birthday: null,
      playaName: null,
      bio: null,
      homeCity: null,
      otherAllergies: null,
      tshirtSize: null,
    });
    const formData = profileToFormData(profile);

    expect(formData.phone).toBe("");
    expect(formData.emergency_contact_name).toBe("");
    expect(formData.emergency_contact_relationship).toBe("");
    expect(formData.emergency_contact_phone).toBe("");
    expect(formData.birthday).toBe("");
    expect(formData.playa_name).toBe("");
    expect(formData.bio).toBe("");
    expect(formData.home_city).toBe("");
    expect(formData.other_allergies).toBe("");
    expect(formData.tshirt_size).toBe("");
  });

  it("maps null attendance_response to 'undecided'", () => {
    const profile = makeProfile({ attendance_response: null });
    const formData = profileToFormData(profile);

    expect(formData.attendance_response).toBe("undecided");
  });

  it("preserves non-null attendance_response", () => {
    const profile = makeProfile({ attendance_response: "attending" });
    const formData = profileToFormData(profile);

    expect(formData.attendance_response).toBe("attending");
  });

  it("maps null optional enums to undefined", () => {
    const profile = makeProfile({
      transport_mode: null,
      departure_transport_mode: null,
      bike_type_preference: null,
      cook_or_clean_preference: null,
    });
    const formData = profileToFormData(profile);

    expect(formData.transport_mode).toBeUndefined();
    expect(formData.departure_transport_mode).toBeUndefined();
    expect(formData.bike_type_preference).toBeUndefined();
    expect(formData.cook_or_clean_preference).toBeUndefined();
  });

  it("preserves populated enum values", () => {
    const profile = makeProfile({
      transport_mode: "burner_bus",
      departure_transport_mode: "personal_vehicle",
      bike_type_preference: "ebike",
      cook_or_clean_preference: "cook",
    });
    const formData = profileToFormData(profile);

    expect(formData.transport_mode).toBe("burner_bus");
    expect(formData.departure_transport_mode).toBe("personal_vehicle");
    expect(formData.bike_type_preference).toBe("ebike");
    expect(formData.cook_or_clean_preference).toBe("cook");
  });

  it("expands null socialMedia into empty string fields", () => {
    const profile = makeProfile({ socialMedia: null });
    const formData = profileToFormData(profile);

    expect(formData.social_media).toEqual({
      instagram: "",
      twitter: "",
      tiktok: "",
      facebook: "",
    });
  });

  it("preserves populated socialMedia", () => {
    const profile = makeProfile({
      socialMedia: { instagram: "@me", twitter: "@x", tiktok: "@tok", facebook: "fb.me" },
    });
    const formData = profileToFormData(profile);

    expect(formData.social_media).toEqual({
      instagram: "@me",
      twitter: "@x",
      tiktok: "@tok",
      facebook: "fb.me",
    });
  });

  it("maps null boolean fields to false", () => {
    const profile = makeProfile({
      is_build_week: null,
      is_strike: null,
      wants_bike_rental: null,
      hasEpipen: null,
      showSocialsInDirectory: null,
    });
    const formData = profileToFormData(profile);

    expect(formData.is_build_week).toBe(false);
    expect(formData.is_strike).toBe(false);
    expect(formData.wants_bike_rental).toBe(false);
    expect(formData.has_epipen).toBe(false);
    expect(formData.show_socials_in_directory).toBe(false);
  });

  it("maps null arrays to empty arrays", () => {
    const profile = makeProfile({
      dietaryRestrictions: null,
      teamInterests: null,
    });
    const formData = profileToFormData(profile);

    expect(formData.dietary_restrictions).toEqual([]);
    expect(formData.team_interests).toEqual([]);
  });

  it("preserves populated arrays", () => {
    const profile = makeProfile({
      dietaryRestrictions: ["vegan", "gluten_free"],
      teamInterests: ["kitchen", "power"],
    });
    const formData = profileToFormData(profile);

    expect(formData.dietary_restrictions).toEqual(["vegan", "gluten_free"]);
    expect(formData.team_interests).toEqual(["kitchen", "power"]);
  });

  it("maps null Burner Air and Private Plane fields to empty strings, so the inputs stay controlled", () => {
    // Arrange: the factory stores all eight as null
    const profile = makeProfile();

    // Act
    const formData = profileToFormData(profile);

    // Assert
    expect(formData).toMatchObject({
      burner_air_arrival_date: "",
      burner_air_arrival_time: "",
      burner_air_departure_date: "",
      burner_air_departure_time: "",
      private_plane_arrival_date: "",
      private_plane_arrival_time: "",
      private_plane_departure_date: "",
      private_plane_departure_time: "",
    });
  });

  it("carries stored Burner Air and Private Plane values into the form, so a save does not null them", () => {
    // Arrange
    const profile = makeProfile({
      burner_air_arrival_date: "2026-08-29",
      burner_air_arrival_time: "10:00",
      burner_air_departure_date: "2026-09-04",
      burner_air_departure_time: "15:00",
      private_plane_arrival_date: "2026-08-28",
      private_plane_arrival_time: "11:00",
      private_plane_departure_date: "2026-09-05",
      private_plane_departure_time: "16:00",
    });

    // Act
    const formData = profileToFormData(profile);

    // Assert
    expect(formData).toMatchObject({
      burner_air_arrival_date: "2026-08-29",
      burner_air_arrival_time: "10:00",
      burner_air_departure_date: "2026-09-04",
      burner_air_departure_time: "15:00",
      private_plane_arrival_date: "2026-08-28",
      private_plane_arrival_time: "11:00",
      private_plane_departure_date: "2026-09-05",
      private_plane_departure_time: "16:00",
    });
  });
});

describe("toggleDietaryRestriction", () => {
  // Base case: empty list
  it("adds a restriction to an empty list", () => {
    expect(toggleDietaryRestriction([], "vegan", true)).toEqual(["vegan"]);
  });

  // Mutual exclusion: checking "none" clears everything
  it("checking 'none' clears all other restrictions", () => {
    expect(toggleDietaryRestriction(["vegan", "gluten_free"], "none", true)).toEqual(["none"]);
  });

  // Inverse: checking a specific restriction removes "none"
  it("checking a restriction removes 'none'", () => {
    expect(toggleDietaryRestriction(["none"], "vegan", true)).toEqual(["vegan"]);
  });

  // Unchecking
  it("unchecking a restriction removes it", () => {
    expect(toggleDietaryRestriction(["vegan", "gluten_free"], "vegan", false)).toEqual(["gluten_free"]);
  });

  // Unchecking last item
  it("unchecking the last restriction returns empty array", () => {
    expect(toggleDietaryRestriction(["vegan"], "vegan", false)).toEqual([]);
  });

  // Idempotent add — adding something already present does not duplicate
  it("adding an already-present restriction does not duplicate it", () => {
    const result = toggleDietaryRestriction(["vegan"], "vegan", true);
    expect(result).toEqual(["vegan"]);
  });

  // Edge: unchecking "none" itself
  it("unchecking 'none' returns empty array", () => {
    expect(toggleDietaryRestriction(["none"], "none", false)).toEqual([]);
  });
});
