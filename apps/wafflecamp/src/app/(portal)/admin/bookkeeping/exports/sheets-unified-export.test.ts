import { describe, expect, it, vi } from "vitest";

import { buildUnifiedExportTabs, UNIFIED_EXPORT_TABS } from "./sheets-unified-export";

interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}

function createQuery(result: QueryResult) {
  const query = {
    select: () => query,
    order: () => query,
    eq: () => query,
    gte: () => query,
    lte: () => query,
  };

  // The Supabase query builder is thenable, so the mock needs the same shape for Promise.all.
  // biome-ignore lint/suspicious/noThenProperty: this intentionally mirrors Supabase's thenable query builder.
  Object.defineProperty(query, "then", {
    value: <TResult1 = QueryResult, TResult2 = never>(
      onfulfilled?: ((value: QueryResult) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ) => Promise.resolve(result).then(onfulfilled, onrejected),
  });

  return query;
}

function createSupabase(results: QueryResult[]) {
  let index = 0;
  return {
    from: () => {
      const result = results[index++];
      if (!result) {
        throw new Error(`Unexpected query index ${index - 1}`);
      }
      return createQuery(result);
    },
  };
}

function ok(data: unknown): QueryResult {
  return { data, error: null };
}

function err(message: string): QueryResult {
  return { data: null, error: { message } };
}

describe("sheets-unified-export", () => {
  it("uses stable tab names for SheetDB worksheet sync", () => {
    expect(UNIFIED_EXPORT_TABS.members).toBe("Members");
    expect(UNIFIED_EXPORT_TABS.shifts).toBe("Shift signups");
    expect(UNIFIED_EXPORT_TABS.shelters).toBe("Shelters");
    expect(UNIFIED_EXPORT_TABS.power).toBe("Power");
    expect(UNIFIED_EXPORT_TABS.headcount).toBe("Headcount");
    expect(UNIFIED_EXPORT_TABS.dietary).toBe("Dietary");
    expect(UNIFIED_EXPORT_TABS.menu).toBe("Menu");
  });

  it("builds stable rows for each unified export tab", async () => {
    const supabase = createSupabase([
      ok([{ name: "Kitchen" }, { name: "Gate" }]),
      ok([
        {
          user_id: "profile_1",
          ticket_status: "confirmed",
          arrival_date: "2026-08-23",
          departure_date: "2026-09-02",
          arrival_time: "12:00",
          departure_time: null,
          transport_mode: "carpool",
          departure_transport_mode: "bus",
          attendance_response: "yes",
          wants_bike_rental: true,
          bike_type_preference: "cruiser",
          cook_or_clean_preference: "cook",
          is_build_week: false,
          is_strike: true,
          has_will_call_ticket: true,
          ticket_confirmation_number: "ABC123",
          ticket_notes: "Window seat",
          vehicle_pass_confirmation: "VP1",
          vehicle_pass_status: "secured",
        },
        {
          user_id: "profile_2",
          ticket_status: null,
          arrival_date: null,
          departure_date: null,
          arrival_time: null,
          departure_time: null,
          transport_mode: null,
          departure_transport_mode: null,
          attendance_response: null,
          wants_bike_rental: false,
          bike_type_preference: null,
          cook_or_clean_preference: null,
          is_build_week: true,
          is_strike: false,
          has_will_call_ticket: false,
          ticket_confirmation_number: null,
          ticket_notes: null,
          vehicle_pass_confirmation: null,
          vehicle_pass_status: null,
        },
      ]),
      ok([
        {
          id: "profile_1",
          name: "Ada Lovelace",
          email: "ada@example.com",
          phone: "555-0100",
          playa_name: "Compiler",
          emergency_contact: "Grace Hopper, 555-0200",
          emergency_contact_name: "Grace Hopper",
          emergency_contact_phone: "555-0200",
          emergency_contact_relationship: "Friend",
          dietary_restrictions: ["vegan", "gluten-free"],
          other_allergies: null,
          has_epipen: false,
          tshirt_size: "M",
          team_interests: ["Kitchen", "Power"],
          shift_capabilities: "Cooking",
          shelter_assignments: [
            {
              status: "confirmed",
              shelter_id: "shelter_1",
              is_owner: true,
              shelter: { name: "Ada RV", shelter_type: "rv", rv_length_ft: 24, year: 2026 },
            },
            {
              status: "confirmed",
              shelter_id: "old_shelter",
              is_owner: false,
              shelter: { name: "Old RV", shelter_type: "rv", rv_length_ft: 30, year: 2025 },
            },
          ],
        },
        {
          id: "profile_2",
          name: "Filtered Person",
          email: "filtered@example.com",
          phone: null,
          playa_name: null,
          emergency_contact: null,
          emergency_contact_name: null,
          emergency_contact_phone: null,
          emergency_contact_relationship: null,
          dietary_restrictions: "vegetarian",
          other_allergies: "peanuts",
          has_epipen: true,
          tshirt_size: null,
          team_interests: [],
          shift_capabilities: [],
          shelter_assignments: [],
        },
      ]),
      ok([
        {
          user_id: "profile_1",
          shelter_id: "shelter_1",
          is_owner: true,
          shelter: { name: "Ada RV", year: 2026 },
          profile: { name: "Ada Lovelace" },
        },
        {
          user_id: "profile_3",
          shelter_id: "shelter_1",
          is_owner: false,
          shelter: { name: "Ada RV", year: 2026 },
          profile: { name: null },
        },
      ]),
      ok([
        {
          user_id: "profile_1",
          status: "confirmed",
          shift: { year: 2026, shift_date: "2026-08-28", shift_type: { name: "Kitchen" } },
        },
        {
          user_id: "profile_1",
          status: "confirmed",
          shift: { year: 2026, shift_date: "2026-08-27", shift_type: { name: "Kitchen" } },
        },
        {
          user_id: "profile_1",
          status: "confirmed",
          shift: { year: 2026, shift_date: "2026-08-29", shift_type: { name: "Gate" } },
        },
        {
          user_id: "profile_1",
          status: "confirmed",
          shift: { year: 2026, shift_date: "2026-08-30", shift_type: null },
        },
      ]),
      ok([
        {
          user_id: "profile_1",
          has_paid_base_dues: true,
          total_paid: 525,
          has_paid_rv_dues: false,
          owns_rv_shelter: true,
          rv_amperage: 30,
          rv_type: "travel_trailer",
        },
      ]),
      ok([
        {
          date_value: "2026-08-28",
          total_present: 10,
          unknown_dates: 4,
          projected_present: 14,
          vegans: 2,
          vegetarians: 3,
          gluten_free: 1,
          dairy_free: null,
          nut_allergies: 0,
          shellfish_allergies: 1,
          egg_allergies: 0,
          wheat_allergies: null,
          other_restrictions: 2,
        },
      ]),
      ok([
        {
          date: "2026-08-28",
          meal_type: "dinner",
          name: "Waffles",
          description: null,
          per_capita_quantity: 2,
        },
      ]),
      ok([
        {
          name: "Ada RV",
          shelter_type: "rv",
          rv_length_ft: 24,
          rv_amperage: 30,
          max_occupants: 2,
          shelter_assignments: [
            { status: "confirmed", profile: { name: "Ada Lovelace" } },
            { status: "confirmed", profile: null },
            { status: "pending", profile: { name: "Ignored Person" } },
          ],
        },
        {
          name: "Big Bus",
          shelter_type: "trailer",
          rv_length_ft: 40,
          rv_amperage: 50,
          max_occupants: 4,
          shelter_assignments: [],
        },
        {
          name: "Tiny Tent",
          shelter_type: "tent",
          rv_length_ft: null,
          rv_amperage: 100,
          max_occupants: 1,
          shelter_assignments: [],
        },
      ]),
      ok([
        {
          status: "confirmed",
          profile: { name: "Zoe", email: "zoe@example.com" },
          shift: { year: 2026, shift_date: "2026-08-29", shift_type: { name: "Gate" } },
        },
        {
          status: "confirmed",
          profile: { name: "Ada Lovelace", email: "ada@example.com" },
          shift: { year: 2026, shift_date: "2026-08-27", shift_type: { name: "Kitchen" } },
        },
      ]),
    ]);

    const tabs = await buildUnifiedExportTabs(supabase as never, 2026);

    expect(tabs.map((tab) => tab.sheetName)).toEqual([
      "Members",
      "Shift signups",
      "Shelters",
      "Power",
      "Headcount",
      "Dietary",
      "Menu",
    ]);
    expect(tabs.find((tab) => tab.sheetName === "Members")?.rows).toEqual([
      expect.objectContaining({
        Name: "Ada Lovelace",
        Email: "ada@example.com",
        "Has Epipen": "No",
        "Dietary Restrictions": "vegan; gluten-free",
        "Team Interests": "Kitchen; Power",
        "Shift Capabilities": "Cooking",
        "Ticket Status": "confirmed",
        "Will Call Ticket": "Yes",
        "Build Week": "No",
        Strike: "Yes",
        "Shelter Lead": "Yes",
        "Shelter Name": "Ada RV",
        "Shelter Type": "rv",
        "Shelter Size (ft)": "24",
        "Shared with": "Unknown",
        "Base Dues Paid": "Yes",
        "RV Dues Paid": "No",
        "Total Paid": "525",
        "Owns RV Shelter": "Yes",
        "Dues RV Amperage": "30",
        "Dues RV Type": "travel_trailer",
        "Shift: Kitchen": "2026-08-27, 2026-08-28",
        "Shift: Gate": "2026-08-29",
      }),
      expect.objectContaining({
        Name: "Filtered Person",
        Email: "filtered@example.com",
        "Phone Number": "",
        "Dietary Restrictions": "vegetarian",
        "Other Allergies": "peanuts",
        "Has Epipen": "Yes",
        "Team Interests": "",
        "Shift Capabilities": "",
        "Ticket Status": "",
        "Will Call Ticket": "No",
        "Build Week": "Yes",
        Strike: "No",
        "Shelter Lead": "",
        "Shelter Name": "",
        "Shelter Type": "",
        "Shelter Size (ft)": "",
        "Shared with": "",
        "Base Dues Paid": "No",
        "RV Dues Paid": "No",
        "Total Paid": "",
        "Owns RV Shelter": "No",
        "Dues RV Amperage": "",
        "Dues RV Type": "",
        "Shift: Kitchen": "",
        "Shift: Gate": "",
      }),
    ]);
    expect(tabs.find((tab) => tab.sheetName === "Dietary")?.rows).toEqual([
      {
        Name: "Ada Lovelace",
        Email: "ada@example.com",
        "Dietary Restrictions": "vegan; gluten-free",
      },
      {
        Name: "Filtered Person",
        Email: "filtered@example.com",
        "Dietary Restrictions": "vegetarian",
      },
    ]);
    expect(tabs.find((tab) => tab.sheetName === "Headcount")?.rows).toEqual([
      {
        Date: "2026-08-28",
        "Total Present": 10,
        "Unknown Dates": 4,
        "Projected Present": 14,
        Vegans: 2,
        Vegetarians: 3,
        "Gluten-Free": 1,
        "Dairy-Free": "",
        "Nut Allergies": 0,
        "Shellfish Allergies": 1,
        "Egg Allergies": 0,
        "Wheat Allergies": "",
        "Other Restrictions": 2,
      },
    ]);
    expect(tabs.find((tab) => tab.sheetName === "Menu")?.rows).toEqual([
      {
        Date: "2026-08-28",
        Meal: "dinner",
        Item: "Waffles",
        Description: "",
        "Per Capita Qty": 2,
      },
    ]);
    expect(tabs.find((tab) => tab.sheetName === "Shelters")?.rows).toEqual([
      {
        Name: "Ada RV",
        Type: "rv",
        "RV Length (ft)": 24,
        Amperage: 30,
        "Max Occupants": 2,
        Members: "Ada Lovelace; Unknown",
      },
      {
        Name: "Big Bus",
        Type: "trailer",
        "RV Length (ft)": 40,
        Amperage: 50,
        "Max Occupants": 4,
        Members: "",
      },
      {
        Name: "Tiny Tent",
        Type: "tent",
        "RV Length (ft)": "",
        Amperage: 100,
        "Max Occupants": 1,
        Members: "",
      },
    ]);
    expect(tabs.find((tab) => tab.sheetName === "Power")?.rows).toEqual([
      { Amperage: "30 Amp", Count: 1 },
      { Amperage: "50 Amp", Count: 1 },
      { Amperage: "100 Amp", Count: 0 },
    ]);
    expect(tabs.find((tab) => tab.sheetName === "Shift signups")?.rows).toEqual([
      {
        Name: "Ada Lovelace",
        Email: "ada@example.com",
        "Shift Date": "2026-08-27",
        "Shift Type": "Kitchen",
        Status: "confirmed",
      },
      {
        Name: "Zoe",
        Email: "zoe@example.com",
        "Shift Date": "2026-08-29",
        "Shift Type": "Gate",
        Status: "confirmed",
      },
    ]);
  });

  it("throws with the labeled query name when a source query fails", async () => {
    const supabase = createSupabase([
      ok([]),
      ok([]),
      err("profiles are unavailable"),
      ok([]),
      ok([]),
      ok([]),
      ok([]),
      ok([]),
      ok([]),
      ok([]),
    ]);

    await expect(buildUnifiedExportTabs(supabase as never, 2026)).rejects.toThrow(
      "Export query failed (profiles): profiles are unavailable",
    );
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// buildUnifiedExportTabs — comprehensive branch coverage
// ──────────────────────────────────────────────────────────────────────────────

// biome-ignore lint/suspicious/noExplicitAny: test helper
function makeChain(resolveWith: any) {
  // biome-ignore lint/suspicious/noExplicitAny: test helper
  const chain: any = {};
  for (const m of ["select", "eq", "neq", "order", "gte", "lte", "filter"]) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  // biome-ignore lint/suspicious/noThenProperty: test helper implements PromiseLike
  chain.then = (resolve: (v: unknown) => unknown, reject?: (v: unknown) => unknown) =>
    Promise.resolve(resolveWith).then(resolve, reject);
  return chain;
}

/**
 * Builds a minimal Supabase client mock. tableResults keys are table names;
 * use "shift_signups:2" for the second call to shift_signups.
 */
function makeSupabase(tableResults: Record<string, { data: unknown; error: unknown }>) {
  const callCounts: Record<string, number> = {};
  return {
    from: vi.fn().mockImplementation((table: string) => {
      callCounts[table] = (callCounts[table] ?? 0) + 1;
      const key = callCounts[table] > 1 ? `${table}:${callCounts[table]}` : table;
      const result = tableResults[key] ?? tableResults[table] ?? { data: [], error: null };
      return makeChain(result);
    }),
  };
}

describe("buildUnifiedExportTabs", () => {
  it("returns 7 tabs in the correct order with empty rows when no data", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const supabase = makeSupabase({}) as any;
    const tabs = await buildUnifiedExportTabs(supabase, 2024);

    expect(tabs).toHaveLength(7);
    expect(tabs.map((t) => t.sheetName)).toEqual([
      "Members",
      "Shift signups",
      "Shelters",
      "Power",
      "Headcount",
      "Dietary",
      "Menu",
    ]);
    const powerTab = tabs.find((t) => t.sheetName === "Power");
    // Power always has 3 summary rows (one per amperage bucket), all with count 0
    expect(powerTab?.rows).toEqual([
      { Amperage: "30 Amp", Count: 0 },
      { Amperage: "50 Amp", Count: 0 },
      { Amperage: "100 Amp", Count: 0 },
    ]);
    for (const tab of tabs.filter((t) => t.sheetName !== "Power")) {
      expect(tab.rows).toEqual([]);
    }
  });

  it("throws when shift_types query fails", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const supabase = makeSupabase({ shift_types: { data: null, error: { message: "DB error" } } }) as any;
    await expect(buildUnifiedExportTabs(supabase, 2024)).rejects.toThrow("Export query failed (shift_types): DB error");
  });

  it("throws when profiles query fails", async () => {
    const supabase = makeSupabase({
      profiles: { data: null, error: { message: "Profiles failed" } },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;
    await expect(buildUnifiedExportTabs(supabase, 2024)).rejects.toThrow("Profiles failed");
  });

  it("throws when shelters query fails", async () => {
    const supabase = makeSupabase({
      shelters: { data: null, error: { message: "Shelters failed" } },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;
    await expect(buildUnifiedExportTabs(supabase, 2024)).rejects.toThrow("Shelters failed");
  });

  it("throws when headcount query fails", async () => {
    const supabase = makeSupabase({
      daily_headcount: { data: null, error: { message: "Headcount failed" } },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;
    await expect(buildUnifiedExportTabs(supabase, 2024)).rejects.toThrow("Headcount failed");
  });

  it("throws when menu_items query fails", async () => {
    const supabase = makeSupabase({
      menu_items: { data: null, error: { message: "Menu failed" } },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;
    await expect(buildUnifiedExportTabs(supabase, 2024)).rejects.toThrow("Menu failed");
  });

  it("str() — converts null/undefined to empty string", async () => {
    const supabase = makeSupabase({
      member_camp_years: { data: [{ user_id: "u1", ticket_status: null, attendance_response: null }], error: null },
      profiles: {
        data: [
          {
            id: "u1",
            name: null,
            email: null,
            phone: null,
            playa_name: null,
            emergency_contact: null,
            emergency_contact_name: null,
            emergency_contact_phone: null,
            emergency_contact_relationship: null,
            dietary_restrictions: null,
            other_allergies: null,
            has_epipen: null,
            tshirt_size: null,
            team_interests: null,
            shift_capabilities: null,
            shelter_assignments: [],
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const memberTab = tabs.find((t) => t.sheetName === "Members");
    expect(memberTab?.rows).toHaveLength(1);
    const row = memberTab?.rows[0];
    expect(row?.Name).toBe("");
    expect(row?.Email).toBe("");
    expect(row?.["Ticket Status"]).toBe("");
  });

  it("str() — converts boolean true to 'Yes' and false to 'No'", async () => {
    const supabase = makeSupabase({
      member_camp_years: {
        data: [
          {
            user_id: "u1",
            is_build_week: true,
            is_strike: false,
            wants_bike_rental: false,
            has_will_call_ticket: true,
          },
        ],
        error: null,
      },
      profiles: {
        data: [
          {
            id: "u1",
            name: "Alice",
            email: "a@example.com",
            has_epipen: true,
            dietary_restrictions: null,
            shelter_assignments: [],
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const memberTab = tabs.find((t) => t.sheetName === "Members");
    const row = memberTab?.rows[0];
    expect(row?.["Build Week"]).toBe("Yes");
    expect(row?.Strike).toBe("No");
    expect(row?.["Has Epipen"]).toBe("Yes");
  });

  it("str() — converts finite number to string", async () => {
    const supabase = makeSupabase({
      member_camp_years: { data: [{ user_id: "u1" }], error: null },
      profiles: {
        data: [{ id: "u1", name: "Bob", email: "b@example.com", dietary_restrictions: null, shelter_assignments: [] }],
        error: null,
      },
      member_dues_status: {
        data: [{ user_id: "u1", has_paid_base_dues: true, total_paid: 42, rv_amperage: null, rv_type: null }],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const memberTab = tabs.find((t) => t.sheetName === "Members");
    const row = memberTab?.rows[0];
    expect(row?.["Total Paid"]).toBe("42");
  });

  it("joinList() — returns joined for array, string as-is, empty string for empty array", async () => {
    const supabase = makeSupabase({
      member_camp_years: { data: [{ user_id: "u1" }], error: null },
      profiles: {
        data: [
          {
            id: "u1",
            name: "Carol",
            email: "c@example.com",
            dietary_restrictions: ["vegan", "gluten-free"],
            team_interests: "art",
            shift_capabilities: [],
            shelter_assignments: [],
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const memberTab = tabs.find((t) => t.sheetName === "Members");
    const row = memberTab?.rows[0];
    expect(row?.["Dietary Restrictions"]).toBe("vegan; gluten-free");
    expect(row?.["Team Interests"]).toBe("art");
    expect(row?.["Shift Capabilities"]).toBe("");
  });

  it("filters out profiles that have no campYear entry", async () => {
    const supabase = makeSupabase({
      member_camp_years: { data: [{ user_id: "u1" }], error: null },
      profiles: {
        data: [
          { id: "u1", name: "InCamp", email: "in@example.com", dietary_restrictions: null, shelter_assignments: [] },
          {
            id: "u2",
            name: "NotInCamp",
            email: "out@example.com",
            dietary_restrictions: null,
            shelter_assignments: [],
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const memberTab = tabs.find((t) => t.sheetName === "Members");
    expect(memberTab?.rows).toHaveLength(1);
    expect(memberTab?.rows[0].Name).toBe("InCamp");
  });

  it("skips shelter_assignments with null shelter_id when building sharedWith map", async () => {
    const supabase = makeSupabase({
      member_camp_years: { data: [{ user_id: "u1" }], error: null },
      profiles: {
        data: [
          { id: "u1", name: "Alice", email: "a@example.com", dietary_restrictions: null, shelter_assignments: [] },
        ],
        error: null,
      },
      shelter_assignments: {
        data: [
          { user_id: "u1", shelter_id: null, is_owner: false, shelter: { name: "Tent", year: 2024 }, profile: null },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const memberTab = tabs.find((t) => t.sheetName === "Members");
    expect(memberTab?.rows).toHaveLength(1);
  });

  it("computes sharedWith for members sharing a shelter", async () => {
    const supabase = makeSupabase({
      member_camp_years: { data: [{ user_id: "u1" }, { user_id: "u2" }], error: null },
      profiles: {
        data: [
          {
            id: "u1",
            name: "Alice",
            email: "a@example.com",
            dietary_restrictions: null,
            shelter_assignments: [
              {
                status: "confirmed",
                shelter_id: "s1",
                is_owner: true,
                shelter: { name: "Tent A", shelter_type: "tent", rv_length_ft: null, year: 2024 },
              },
            ],
          },
          {
            id: "u2",
            name: "Bob",
            email: "b@example.com",
            dietary_restrictions: null,
            shelter_assignments: [
              {
                status: "confirmed",
                shelter_id: "s1",
                is_owner: false,
                shelter: { name: "Tent A", shelter_type: "tent", rv_length_ft: null, year: 2024 },
              },
            ],
          },
        ],
        error: null,
      },
      shelter_assignments: {
        data: [
          {
            user_id: "u1",
            shelter_id: "s1",
            is_owner: true,
            shelter: { name: "Tent A", year: 2024 },
            profile: { name: "Alice" },
          },
          {
            user_id: "u2",
            shelter_id: "s1",
            is_owner: false,
            shelter: { name: "Tent A", year: 2024 },
            profile: { name: "Bob" },
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const memberTab = tabs.find((t) => t.sheetName === "Members");
    const alice = memberTab?.rows.find((r) => r.Name === "Alice");
    expect(alice?.["Shared with"]).toBe("Bob");
    expect(alice?.["Shelter Lead"]).toBe("Yes");
  });

  it("adds shift columns per shift type and sorts dates", async () => {
    const supabase = makeSupabase({
      shift_types: { data: [{ name: "Kitchen" }, { name: "Setup" }], error: null },
      member_camp_years: { data: [{ user_id: "u1" }], error: null },
      profiles: {
        data: [
          { id: "u1", name: "Alice", email: "a@example.com", dietary_restrictions: null, shelter_assignments: [] },
        ],
        error: null,
      },
      shift_signups: {
        data: [
          {
            user_id: "u1",
            status: "confirmed",
            shift: { year: 2024, shift_date: "2024-08-27", shift_type: { name: "Kitchen" } },
          },
          {
            user_id: "u1",
            status: "confirmed",
            shift: { year: 2024, shift_date: "2024-08-26", shift_type: { name: "Kitchen" } },
          },
        ],
        error: null,
      },
      "shift_signups:2": { data: [], error: null },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const memberTab = tabs.find((t) => t.sheetName === "Members");
    const row = memberTab?.rows[0];
    expect(row?.["Shift: Kitchen"]).toBe("2024-08-26, 2024-08-27");
    expect(row?.["Shift: Setup"]).toBe("");
  });

  it("skips shift signups with no shift_type.name", async () => {
    const supabase = makeSupabase({
      shift_types: { data: [{ name: "Kitchen" }], error: null },
      member_camp_years: { data: [{ user_id: "u1" }], error: null },
      profiles: {
        data: [
          { id: "u1", name: "Alice", email: "a@example.com", dietary_restrictions: null, shelter_assignments: [] },
        ],
        error: null,
      },
      shift_signups: {
        data: [
          { user_id: "u1", status: "confirmed", shift: { year: 2024, shift_date: "2024-08-27", shift_type: null } },
        ],
        error: null,
      },
      "shift_signups:2": { data: [], error: null },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const memberTab = tabs.find((t) => t.sheetName === "Members");
    const row = memberTab?.rows[0];
    expect(row?.["Shift: Kitchen"]).toBe("");
  });

  it("dietaryRows: includes string (non-empty) and array (non-empty), excludes empty array", async () => {
    const supabase = makeSupabase({
      member_camp_years: {
        data: [{ user_id: "u1" }, { user_id: "u2" }, { user_id: "u3" }],
        error: null,
      },
      profiles: {
        data: [
          { id: "u1", name: "A", email: "a@example.com", dietary_restrictions: "vegan", shelter_assignments: [] },
          { id: "u2", name: "B", email: "b@example.com", dietary_restrictions: ["nut-free"], shelter_assignments: [] },
          { id: "u3", name: "C", email: "c@example.com", dietary_restrictions: [], shelter_assignments: [] },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const dietaryTab = tabs.find((t) => t.sheetName === "Dietary");
    expect(dietaryTab?.rows).toHaveLength(2);
    expect(dietaryTab?.rows.map((r) => r.Name)).toEqual(["A", "B"]);
  });

  it("dietaryRows: empty string dietary_restrictions is filtered out", async () => {
    const supabase = makeSupabase({
      member_camp_years: { data: [{ user_id: "u1" }], error: null },
      profiles: {
        data: [{ id: "u1", name: "A", email: "a@example.com", dietary_restrictions: "", shelter_assignments: [] }],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const dietaryTab = tabs.find((t) => t.sheetName === "Dietary");
    expect(dietaryTab?.rows).toHaveLength(0);
  });

  it("headcountRows: maps all fields and handles null values as empty string", async () => {
    const supabase = makeSupabase({
      daily_headcount: {
        data: [
          {
            date_value: "2024-08-25",
            total_present: 100,
            vegans: 10,
            vegetarians: null,
            gluten_free: 5,
            dairy_free: null,
            nut_allergies: 2,
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const headcountTab = tabs.find((t) => t.sheetName === "Headcount");
    expect(headcountTab?.rows).toHaveLength(1);
    expect(headcountTab?.rows[0]["Total Present"]).toBe(100);
    expect(headcountTab?.rows[0].Vegetarians).toBe(""); // null → ""
  });

  it("powerRows: categorizes RV shelters into 30/50/100 amp buckets", async () => {
    const supabase = makeSupabase({
      shelters: {
        data: [
          {
            name: "RV1",
            shelter_type: "rv",
            rv_length_ft: 25,
            rv_amperage: 30,
            max_occupants: 2,
            shelter_assignments: [],
          },
          {
            name: "RV2",
            shelter_type: "rv",
            rv_length_ft: 35,
            rv_amperage: 50,
            max_occupants: 4,
            shelter_assignments: [],
          },
          {
            name: "RV3",
            shelter_type: "rv",
            rv_length_ft: 45,
            rv_amperage: 100,
            max_occupants: 6,
            shelter_assignments: [],
          },
          {
            name: "Tent1",
            shelter_type: "tent",
            rv_length_ft: null,
            rv_amperage: null,
            max_occupants: 2,
            shelter_assignments: [],
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const powerTab = tabs.find((t) => t.sheetName === "Power");
    expect(powerTab?.rows).toEqual([
      { Amperage: "30 Amp", Count: 1 },
      { Amperage: "50 Amp", Count: 1 },
      { Amperage: "100 Amp", Count: 1 },
    ]);
  });

  it("shelterRows: members list includes confirmed only, null profile → 'Unknown'", async () => {
    const supabase = makeSupabase({
      shelters: {
        data: [
          {
            name: "Big Tent",
            shelter_type: "tent",
            rv_length_ft: null,
            rv_amperage: null,
            max_occupants: 5,
            shelter_assignments: [
              { status: "confirmed", profile: { name: "Alice" } },
              { status: "pending", profile: { name: "Bob" } },
              { status: "confirmed", profile: null },
            ],
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const sheltersTab = tabs.find((t) => t.sheetName === "Shelters");
    expect(sheltersTab?.rows[0].Members).toBe("Alice; Unknown");
  });

  it("shiftSignupRows: skips signups where shift is null", async () => {
    const supabase = makeSupabase({
      "shift_signups:2": {
        data: [
          { status: "confirmed", profile: { name: "Alice", email: "a@example.com" }, shift: null },
          {
            status: "confirmed",
            profile: { name: "Bob", email: "b@example.com" },
            shift: { year: 2024, shift_date: "2024-08-25", shift_type: { name: "Kitchen" } },
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const shiftsTab = tabs.find((t) => t.sheetName === "Shift signups");
    expect(shiftsTab?.rows).toHaveLength(1);
    expect(shiftsTab?.rows[0].Name).toBe("Bob");
  });

  it("shiftSignupRows: handles null profile and null shift_type.name", async () => {
    const supabase = makeSupabase({
      "shift_signups:2": {
        data: [
          { status: "confirmed", profile: null, shift: { year: 2024, shift_date: "2024-08-25", shift_type: null } },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const shiftsTab = tabs.find((t) => t.sheetName === "Shift signups");
    expect(shiftsTab?.rows).toHaveLength(1);
    expect(shiftsTab?.rows[0].Name).toBe("");
    expect(shiftsTab?.rows[0]["Shift Type"]).toBe("");
  });

  it("menuRows: maps all fields correctly", async () => {
    const supabase = makeSupabase({
      menu_items: {
        data: [{ date: "2024-08-25", meal_type: "dinner", name: "Tacos", description: "Yum", per_capita_quantity: 2 }],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const menuTab = tabs.find((t) => t.sheetName === "Menu");
    expect(menuTab?.rows[0]).toEqual({
      Date: "2024-08-25",
      Meal: "dinner",
      Item: "Tacos",
      Description: "Yum",
      "Per Capita Qty": 2,
    });
  });

  it("member row: shelter size shown when rv_length_ft present, empty when null", async () => {
    const supabase = makeSupabase({
      member_camp_years: { data: [{ user_id: "u1" }], error: null },
      profiles: {
        data: [
          {
            id: "u1",
            name: "Alice",
            email: "a@example.com",
            dietary_restrictions: null,
            shelter_assignments: [
              {
                status: "confirmed",
                shelter_id: "s1",
                is_owner: false,
                shelter: { name: "Big RV", shelter_type: "rv", rv_length_ft: 35, year: 2024 },
              },
            ],
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const row = tabs.find((t) => t.sheetName === "Members")?.rows[0];
    expect(row?.["Shelter Size (ft)"]).toBe("35");
    expect(row?.["Shelter Lead"]).toBe("");
  });

  it("throws when member_camp_years query fails", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const supabase = makeSupabase({ member_camp_years: { data: null, error: { message: "CampYears failed" } } }) as any;
    await expect(buildUnifiedExportTabs(supabase, 2024)).rejects.toThrow("CampYears failed");
  });

  it("throws when shelter_assignments query fails", async () => {
    const supabase = makeSupabase({
      shelter_assignments: { data: null, error: { message: "Assignments failed" } },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;
    await expect(buildUnifiedExportTabs(supabase, 2024)).rejects.toThrow("Assignments failed");
  });

  it("throws when shift_signups (by shift type) query fails", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const supabase = makeSupabase({ shift_signups: { data: null, error: { message: "Signups failed" } } }) as any;
    await expect(buildUnifiedExportTabs(supabase, 2024)).rejects.toThrow("Signups failed");
  });

  it("throws when member_dues_status query fails", async () => {
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    const supabase = makeSupabase({ member_dues_status: { data: null, error: { message: "Dues failed" } } }) as any;
    await expect(buildUnifiedExportTabs(supabase, 2024)).rejects.toThrow("Dues failed");
  });

  it("headcountRows: null nut_allergies falls back to empty string (line 370 ?? right branch)", async () => {
    const supabase = makeSupabase({
      daily_headcount: {
        data: [
          {
            date_value: "2024-08-25",
            total_present: null,
            vegans: null,
            vegetarians: 5,
            gluten_free: null,
            dairy_free: 3,
            nut_allergies: null,
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const headcountTab = tabs.find((t) => t.sheetName === "Headcount");
    expect(headcountTab?.rows[0]["Nut Allergies"]).toBe("");
    expect(headcountTab?.rows[0]["Total Present"]).toBe("");
  });

  it("menuRows: null per_capita_quantity falls back to empty string (line 378 ?? right branch)", async () => {
    const supabase = makeSupabase({
      menu_items: {
        data: [
          { date: "2024-08-25", meal_type: "breakfast", name: "Waffles", description: null, per_capita_quantity: null },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const menuTab = tabs.find((t) => t.sheetName === "Menu");
    expect(menuTab?.rows[0]["Per Capita Qty"]).toBe("");
  });

  it("shelterRows: null shelter_assignments and null max_occupants (lines 383, 393 ?? right branches)", async () => {
    const supabase = makeSupabase({
      shelters: {
        data: [
          {
            name: "Mystery Tent",
            shelter_type: "tent",
            rv_length_ft: null,
            rv_amperage: null,
            max_occupants: null,
            shelter_assignments: null,
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const sheltersTab = tabs.find((t) => t.sheetName === "Shelters");
    expect(sheltersTab?.rows[0].Members).toBe("");
    expect(sheltersTab?.rows[0]["Max Occupants"]).toBe("");
  });

  it("throws when shift_signups (flat) query fails", async () => {
    const supabase = makeSupabase({
      "shift_signups:2": { data: null, error: { message: "Flat signups failed" } },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;
    await expect(buildUnifiedExportTabs(supabase, 2024)).rejects.toThrow("Flat signups failed");
  });

  it("handles null data (no error) for headcount, menu, shelters, shift_signups_flat (lines 363/373/381/418 ?? right branches)", async () => {
    // All four queries return {data: null, error: null} — throwIfQueryError passes,
    // the ?? [] right branch fires for each, and the result has empty rows for those tabs.
    const supabase = makeSupabase({
      daily_headcount: { data: null, error: null },
      menu_items: { data: null, error: null },
      shelters: { data: null, error: null },
      "shift_signups:2": { data: null, error: null },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);

    const headcountTab = tabs.find((t) => t.sheetName === "Headcount");
    const menuTab = tabs.find((t) => t.sheetName === "Menu");
    const shiftsTab = tabs.find((t) => t.sheetName === "Shift signups");
    const sheltersTab = tabs.find((t) => t.sheetName === "Shelters");

    expect(headcountTab?.rows).toEqual([]);
    expect(menuTab?.rows).toEqual([]);
    expect(shiftsTab?.rows).toEqual([]);
    expect(sheltersTab?.rows).toEqual([]);
  });

  it("str() — returns empty string for non-finite numbers (Infinity, NaN)", async () => {
    const supabase = makeSupabase({
      member_camp_years: { data: [{ user_id: "u1" }], error: null },
      profiles: {
        data: [{ id: "u1", name: "Bob", email: "b@example.com", dietary_restrictions: null, shelter_assignments: [] }],
        error: null,
      },
      member_dues_status: {
        data: [
          {
            user_id: "u1",
            has_paid_base_dues: true,
            total_paid: Number.POSITIVE_INFINITY,
            rv_amperage: Number.NaN,
            rv_type: null,
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const row = tabs.find((t) => t.sheetName === "Members")?.rows[0];
    // Non-finite numbers should return empty string
    expect(row?.["Total Paid"]).toBe("");
    expect(row?.["Dues RV Amperage"]).toBe("");
  });

  it("member row: dues fields empty when no dues entry exists", async () => {
    const supabase = makeSupabase({
      member_camp_years: { data: [{ user_id: "u1" }], error: null },
      profiles: {
        data: [
          { id: "u1", name: "Alice", email: "a@example.com", dietary_restrictions: null, shelter_assignments: [] },
        ],
        error: null,
      },
      member_dues_status: { data: [], error: null },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const row = tabs.find((t) => t.sheetName === "Members")?.rows[0];
    expect(row?.["Base Dues Paid"]).toBe("No");
    expect(row?.["Total Paid"]).toBe("");
    expect(row?.["Dues RV Amperage"]).toBe("");
  });

  it("sharedWith: co-occupant with null profile name renders as 'Unknown' (line 290 ?? right branch)", async () => {
    const supabase = makeSupabase({
      member_camp_years: { data: [{ user_id: "u1" }, { user_id: "u2" }], error: null },
      profiles: {
        data: [
          {
            id: "u1",
            name: "Alice",
            email: "a@example.com",
            dietary_restrictions: null,
            shelter_assignments: [
              {
                status: "confirmed",
                shelter_id: "s1",
                is_owner: true,
                shelter: { name: "Tent A", shelter_type: "tent", rv_length_ft: null, year: 2024 },
              },
            ],
          },
          {
            id: "u2",
            name: "Bob",
            email: "b@example.com",
            dietary_restrictions: null,
            shelter_assignments: [
              {
                status: "confirmed",
                shelter_id: "s1",
                is_owner: false,
                shelter: { name: "Tent A", shelter_type: "tent", rv_length_ft: null, year: 2024 },
              },
            ],
          },
        ],
        error: null,
      },
      shelter_assignments: {
        data: [
          {
            user_id: "u1",
            shelter_id: "s1",
            is_owner: true,
            shelter: { name: "Tent A", year: 2024 },
            profile: { name: "Alice" },
          },
          {
            user_id: "u2",
            shelter_id: "s1",
            is_owner: false,
            shelter: { name: "Tent A", year: 2024 },
            profile: null,
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const memberTab = tabs.find((t) => t.sheetName === "Members");
    const alice = memberTab?.rows.find((r) => r.Name === "Alice");
    expect(alice?.["Shared with"]).toBe("Unknown");
  });

  it("member row: RV Dues Paid and Owns RV Shelter show 'Yes' when true (lines 337/339 true branches)", async () => {
    const supabase = makeSupabase({
      member_camp_years: { data: [{ user_id: "u1" }], error: null },
      profiles: {
        data: [
          { id: "u1", name: "Alice", email: "a@example.com", dietary_restrictions: null, shelter_assignments: [] },
        ],
        error: null,
      },
      member_dues_status: {
        data: [
          {
            user_id: "u1",
            has_paid_base_dues: true,
            has_paid_rv_dues: true,
            owns_rv_shelter: true,
            total_paid: 200,
            rv_amperage: null,
            rv_type: null,
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);
    const row = tabs.find((t) => t.sheetName === "Members")?.rows[0];
    expect(row?.["RV Dues Paid"]).toBe("Yes");
    expect(row?.["Owns RV Shelter"]).toBe("Yes");
  });
});

describe("buildUnifiedExportTabs — null ?? [] branch coverage (B10-B13, B17-B18)", () => {
  it("uses empty arrays when shift_types, shelter_assignments, shift_signups, and member_dues_status return null data", async () => {
    // campYears and profiles have data so the loop runs (profiles filter keeps them in)
    // All other tables have null data to hit ?? [] arm1 branches
    const supabase = makeSupabase({
      shift_types: { data: null, error: null }, // B10 arm1
      member_camp_years: { data: null, error: null }, // B11 arm1
      profiles: { data: null, error: null }, // B12 arm1
      shelter_assignments: { data: null, error: null }, // B13 arm1
      shift_signups: { data: null, error: null }, // B18 arm1
      member_dues_status: { data: null, error: null }, // B17 arm1
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);

    // Members tab should have no rows (no camp years → no profiles pass filter)
    const membersTab = tabs.find((t) => t.sheetName === "Members");
    expect(membersTab?.rows).toEqual([]);
    // Shift signups tab should be empty
    const shiftsTab = tabs.find((t) => t.sheetName === "Shift signups");
    expect(shiftsTab?.rows).toEqual([]);
  });

  it("handles null shelter_assignments on profile (B22 arm1: shelter_assignments ?? [])", async () => {
    const supabase = makeSupabase({
      member_camp_years: { data: [{ user_id: "u1" }], error: null },
      profiles: {
        data: [
          {
            id: "u1",
            name: "Test User",
            email: "test@test.com",
            dietary_restrictions: [],
            shelter_assignments: null, // null → B22 arm1 fires
          },
        ],
        error: null,
      },
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    }) as any;

    const tabs = await buildUnifiedExportTabs(supabase, 2024);

    // Profile appears in Members tab even with null shelter_assignments
    const membersTab = tabs.find((t) => t.sheetName === "Members");
    expect(membersTab?.rows).toHaveLength(1);
    // Shelters info should be empty/default
    expect(membersTab?.rows[0]?.["Shelter Name"]).toBe("");
  });
});
