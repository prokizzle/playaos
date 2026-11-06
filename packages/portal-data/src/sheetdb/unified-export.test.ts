import { describe, expect, it } from "vitest";

import {
  buildUnifiedExportRows,
  type MemberCampYearExport,
  type ProfileExport,
  type ShelterExport,
  type UnifiedExportInput,
  withParticipationDietary,
} from "./unified-export";

function profile(over: Partial<ProfileExport> = {}): ProfileExport {
  return {
    id: "p1",
    name: "Ada Lovelace",
    email: "ada@example.com",
    phone: "555-0100",
    playaName: "Enchantress",
    emergencyContact: "Bob",
    emergencyContactName: "Bob",
    emergencyContactPhone: "555-0199",
    emergencyContactRelationship: "Partner",
    dietaryRestrictions: null,
    otherAllergies: null,
    hasEpipen: false,
    tshirtSize: "M",
    teamInterests: null,
    shiftCapabilities: null,
    ...over,
  };
}

function campYear(over: Partial<MemberCampYearExport> = {}): MemberCampYearExport {
  return {
    userId: "p1",
    ticketStatus: "confirmed",
    arrivalDate: "2026-08-25",
    arrivalTime: "10:00",
    departureDate: "2026-09-02",
    departureTime: "12:00",
    transportMode: "car",
    departureTransportMode: "car",
    attendanceResponse: "attending",
    wantsBikeRental: true,
    bikeTypePreference: "e-bike",
    cookOrCleanPreference: "cook",
    isBuildWeek: true,
    isStrike: false,
    hasWillCallTicket: true,
    ticketConfirmationNumber: "TC-1",
    ticketNotes: "notes",
    vehiclePassStatus: "approved",
    ...over,
  };
}

function shelter(over: Partial<ShelterExport> = {}): ShelterExport {
  return {
    id: "s1",
    name: "Big RV",
    shelterType: "rv",
    rvLengthFt: 30,
    rvAmperage: 30,
    maxOccupants: 4,
    assignments: [],
    ...over,
  };
}

function input(over: Partial<UnifiedExportInput> = {}): UnifiedExportInput {
  return {
    shiftTypeNames: [],
    campYears: [campYear()],
    profiles: [profile()],
    assignments: [],
    shiftSignups: [],
    dues: [],
    headcounts: [],
    menu: [],
    shelters: [],
    ...over,
  };
}

const tab = (inputValue: UnifiedExportInput, name: string) => {
  const found = buildUnifiedExportRows(inputValue).find((t) => t.sheetName === name);
  if (!found) throw new Error(`missing tab ${name}`);
  return found;
};

describe("buildUnifiedExportRows", () => {
  it("emits the seven Waffles tabs in a stable order", () => {
    expect(buildUnifiedExportRows(input()).map((t) => t.sheetName)).toEqual([
      "Members",
      "Shift signups",
      "Shelters",
      "Power",
      "Headcount",
      "Dietary",
      "Menu",
    ]);
  });

  it("keeps the Waffles member column order and names", () => {
    const rows = tab(input({ shiftTypeNames: ["Kitchen"] }), "Members").rows;
    expect(Object.keys(rows[0])).toEqual([
      "Name",
      "Email",
      "Phone Number",
      "Playa Name",
      "Dietary Restrictions",
      "Other Allergies",
      "Has Epipen",
      "Emergency Contact",
      "Emergency Contact Name",
      "Emergency Contact Phone",
      "Emergency Relationship",
      "T-Shirt Size",
      "Team Interests",
      "Shift Capabilities",
      "Ticket Status",
      "Arrival Date",
      "Arrival Time",
      "Departure Date",
      "Departure Time",
      "Transport (arrival)",
      "Transport (departure)",
      "Attendance Response",
      "Ticket Confirmation",
      "Ticket Notes",
      "Will Call Ticket",
      "Vehicle Pass Status",
      "Build Week",
      "Strike",
      "Cook or Clean Preference",
      "Bike Type Preference",
      "Wants Bike Rental",
      "Shelter Lead",
      "Shelter Name",
      "Shelter Type",
      "Shelter Size (ft)",
      "Shared with",
      "Base Dues Paid",
      "RV Dues Paid",
      "Total Paid",
      "Owns RV Shelter",
      "Dues RV Amperage",
      "Dues RV Type",
      "Shift: Kitchen",
    ]);
    // The one Waffles column PlayOS has no source for is deliberately absent.
    expect(rows[0]).not.toHaveProperty("Vehicle Pass Confirmation");
  });

  it("exports only profiles that have a camp year", () => {
    const rows = tab(
      input({
        profiles: [profile(), profile({ id: "p2", name: "Grace Hopper", email: "grace@example.com" })],
        campYears: [campYear({ userId: "p1" })],
      }),
      "Members",
    ).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].Name).toBe("Ada Lovelace");
  });

  it("formats booleans as Yes/No and nullish cells as empty", () => {
    const rows = tab(
      input({
        profiles: [profile({ hasEpipen: true, phone: null, dietaryRestrictions: ["vegan", "gluten_free"] })],
      }),
      "Members",
    ).rows;
    expect(rows[0]["Has Epipen"]).toBe("Yes");
    expect(rows[0]["Phone Number"]).toBe("");
    expect(rows[0]["Dietary Restrictions"]).toBe("vegan; gluten_free");
    expect(rows[0]["Build Week"]).toBe("Yes");
    expect(rows[0].Strike).toBe("No");
  });

  it("resolves a member's shelter and shares list from assignments", () => {
    const rows = tab(
      input({
        assignments: [
          {
            userId: "p1",
            shelterId: "s1",
            isOwner: true,
            status: "confirmed",
            shelterName: "Big RV",
            shelterType: "rv",
            shelterRvLengthFt: 30,
            shelterYear: 2026,
            profileName: "Ada Lovelace",
          },
          {
            userId: "p2",
            shelterId: "s1",
            isOwner: false,
            status: "confirmed",
            shelterName: "Big RV",
            shelterType: "rv",
            shelterRvLengthFt: 30,
            shelterYear: 2026,
            profileName: "Grace Hopper",
          },
        ],
      }),
      "Members",
    ).rows;
    expect(rows[0]["Shelter Lead"]).toBe("Yes");
    expect(rows[0]["Shelter Name"]).toBe("Big RV");
    expect(rows[0]["Shelter Size (ft)"]).toBe("30");
    expect(rows[0]["Shared with"]).toBe("Grace Hopper");
  });

  it("lists only current-year members with dietary restrictions on the Dietary tab", () => {
    const rows = tab(
      input({
        profiles: [
          profile({ id: "p1", name: "Zoe", dietaryRestrictions: ["vegan"] }),
          profile({ id: "p2", name: "Ada", dietaryRestrictions: null }),
          profile({ id: "p3", name: "Bea", dietaryRestrictions: ["nut_allergy"] }),
          profile({ id: "p4", name: "Applicant", dietaryRestrictions: ["vegan"] }),
        ],
        campYears: [campYear({ userId: "p1" }), campYear({ userId: "p3" })],
      }),
      "Dietary",
    ).rows;
    expect(rows.map((r) => r.Name)).toEqual(["Bea", "Zoe"]);
    expect(rows[0].Dietary).toBe("nut_allergy");
  });

  it("buckets RV amperage into 30/50/100 Amp rows and ignores non-RVs", () => {
    const rows = tab(
      input({
        shelters: [
          shelter({ id: "s1", name: "A", rvAmperage: 30 }),
          shelter({ id: "s2", name: "B", rvAmperage: 50 }),
          shelter({ id: "s3", name: "Tent", shelterType: "tent", rvAmperage: null }),
          shelter({ id: "s4", name: "Unknown", rvAmperage: null }),
        ],
      }),
      "Power",
    ).rows;
    expect(rows).toEqual([
      { "Shelter Name": "A", "RV Length (ft)": 30, "Amperage Required": "30 Amp" },
      { "Shelter Name": "B", "RV Length (ft)": 30, "Amperage Required": "50 Amp" },
    ]);
  });

  it("lists confirmed shelter members and skips pending ones", () => {
    const rows = tab(
      input({
        shelters: [
          shelter({
            assignments: [
              { status: "confirmed", profileName: "Ada" },
              { status: "pending", profileName: "Grace" },
              { status: "confirmed", profileName: null },
            ],
          }),
        ],
      }),
      "Shelters",
    ).rows;
    expect(rows[0].Members).toBe("Ada; Unknown");
    expect(rows[0].Amperage).toBe(30);
  });

  it("sorts shift signups by email and adds dynamic shift columns", () => {
    const rows = tab(
      input({
        shiftTypeNames: ["Kitchen", "Gate"],
        shiftSignups: [
          {
            userId: "p2",
            status: "confirmed",
            shiftDate: "2026-08-27",
            shiftTypeName: "Kitchen",
            shiftYear: 2026,
            profileName: "Grace",
            profileEmail: "grace@example.com",
          },
          {
            userId: "p1",
            status: "confirmed",
            shiftDate: "2026-08-26",
            shiftTypeName: "Kitchen",
            shiftYear: 2026,
            profileName: "Ada",
            profileEmail: "ada@example.com",
          },
        ],
        assignments: [],
      }),
      "Shift signups",
    ).rows;
    expect(rows.map((r) => r.Email)).toEqual(["ada@example.com", "grace@example.com"]);

    const members = tab(
      input({
        shiftTypeNames: ["Kitchen", "Gate"],
        shiftSignups: [
          {
            userId: "p1",
            status: "confirmed",
            shiftDate: "2026-08-28",
            shiftTypeName: "Kitchen",
            shiftYear: 2026,
            profileName: "Ada",
            profileEmail: "ada@example.com",
          },
          {
            userId: "p1",
            status: "confirmed",
            shiftDate: "2026-08-26",
            shiftTypeName: "Kitchen",
            shiftYear: 2026,
            profileName: "Ada",
            profileEmail: "ada@example.com",
          },
        ],
      }),
      "Members",
    ).rows;
    expect(members[0]["Shift: Kitchen"]).toBe("2026-08-26, 2026-08-28");
    expect(members[0]["Shift: Gate"]).toBe("");
  });

  it("maps headcount and menu rows", () => {
    const value = input({
      headcounts: [
        {
          dateValue: "2026-08-25",
          totalPresent: 10,
          vegans: 2,
          vegetarians: 1,
          glutenFree: 3,
          dairyFree: 0,
          nutAllergies: 1,
        },
      ],
      menu: [
        {
          date: "2026-08-25",
          mealType: "breakfast",
          name: "Oatmeal",
          description: "with toppings",
          perCapitaQuantity: "0.250",
        },
      ],
    });
    expect(tab(value, "Headcount").rows[0]).toEqual({
      Date: "2026-08-25",
      "Total Present": 10,
      Vegans: 2,
      Vegetarians: 1,
      "Gluten-Free": 3,
      "Dairy-Free": 0,
      "Nut Allergies": 1,
    });
    expect(tab(value, "Menu").rows[0]).toEqual({
      Date: "2026-08-25",
      Meal: "breakfast",
      Item: "Oatmeal",
      Description: "with toppings",
      "Per Capita Qty": "0.250",
    });
  });
});

describe("withParticipationDietary", () => {
  it("exports the participation's restrictions on the event path, matching the event Headcount tab", () => {
    const profiles = withParticipationDietary(
      [profile({ dietaryRestrictions: ["vegan"] }), profile({ id: "p2", dietaryRestrictions: ["vegan"] })],
      [campYear({ dietaryRestrictions: ["gluten_free"] }), campYear({ userId: "p2", dietaryRestrictions: null })],
    );
    const rows = tab(input({ profiles, campYears: [campYear(), campYear({ userId: "p2" })] }), "Dietary").rows;
    expect(rows).toEqual([{ Name: "Ada Lovelace", Email: "ada@example.com", Dietary: "gluten_free" }]);
    expect(profiles[1]?.dietaryRestrictions).toBeNull();
  });

  it("leaves profiles without a participation unchanged", () => {
    const original = profile({ id: "p9", dietaryRestrictions: ["vegan"] });
    expect(withParticipationDietary([original], [campYear()])).toEqual([original]);
  });
});
