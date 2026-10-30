/**
 * Single SheetDB spreadsheet: multiple categorized tabs derived from current Supabase data
 * (same domains as Ops Binder CSV exports — members, kitchen, infrastructure, shifts).
 * Does not sync removed domains (vendors, inventory, shopping lists, etc.).
 */

import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import { isRvType, type ShelterType } from "@/lib/contracts/shelters";

import { joinList, strCell } from "./sheets-unified-export.selectors";

function throwIfQueryError(label: string, error: PostgrestError | null): void {
  if (error) {
    throw new Error(`Export query failed (${label}): ${error.message}`);
  }
}

export type SheetCellRow = Record<string, string | number | boolean | null>;

/** Nested row from shelters → shelter_assignments in infra export query. */
interface ShelterInfraAssignment {
  status?: string | null;
  profile: { name: string | null } | null;
}

/** Worksheet tab names — create matching tabs in the Google Sheet linked to SheetDB. */
export const UNIFIED_EXPORT_TABS = {
  members: "Members",
  shifts: "Shift signups",
  shelters: "Shelters",
  power: "Power",
  headcount: "Headcount",
  dietary: "Dietary",
  menu: "Menu",
} as const;

const str = strCell;

/**
 * Returns payloads for each tab, in a stable order. Empty tabs are still synced (clears stale rows).
 */
export async function buildUnifiedExportTabs(
  supabase: SupabaseClient,
  year: number,
): Promise<{ sheetName: string; rows: SheetCellRow[] }[]> {
  const T = UNIFIED_EXPORT_TABS;

  const [
    shiftTypesResult,
    campYearsResult,
    profilesResult,
    sheltersAssignResult,
    shiftSignupsResult,
    duesResult,
    headcountsResult,
    menuResult,
    sheltersInfraResult,
    shiftSignupsFlatResult,
  ] = await Promise.all([
    supabase.from("shift_types").select("name").order("name"),
    supabase
      .from("member_camp_years")
      .select(
        `
        user_id,
        ticket_status,
        arrival_date,
        departure_date,
        arrival_time,
        departure_time,
        transport_mode,
        departure_transport_mode,
        attendance_response,
        wants_bike_rental,
        bike_type_preference,
        cook_or_clean_preference,
        is_build_week,
        is_strike,
        has_will_call_ticket,
        ticket_confirmation_number,
        ticket_notes,
        vehicle_pass_confirmation,
        vehicle_pass_status
      `,
      )
      .eq("year", year),
    supabase
      .from("profiles")
      .select(
        `
        id,
        name,
        email,
        phone,
        playa_name,
        emergency_contact,
        emergency_contact_name,
        emergency_contact_phone,
        emergency_contact_relationship,
        dietary_restrictions,
        other_allergies,
        has_epipen,
        tshirt_size,
        team_interests,
        shift_capabilities,
        shelter_assignments!shelter_assignments_user_id_fkey(
          status,
          shelter_id,
          is_owner,
          shelter:shelters!shelter_assignments_shelter_id_fkey(
            name,
            shelter_type,
            rv_length_ft,
            year
          )
        )
      `,
      )
      .order("name"),
    supabase
      .from("shelter_assignments")
      .select(
        `
        user_id,
        shelter_id,
        is_owner,
        shelter:shelters!inner(name, year),
        profile:profiles!shelter_assignments_user_id_fkey(name)
      `,
      )
      .eq("status", "confirmed")
      .eq("shelter.year", year),
    supabase
      .from("shift_signups")
      .select(
        `
        user_id,
        status,
        shift:shifts!shift_signups_shift_id_fkey!inner(
          year,
          shift_date,
          shift_type:shift_types!shifts_shift_type_id_fkey(name)
        )
      `,
      )
      .eq("status", "confirmed")
      .eq("shift.year", year),
    supabase
      .from("member_dues_status")
      .select("user_id, has_paid_base_dues, total_paid, has_paid_rv_dues, owns_rv_shelter, rv_amperage, rv_type")
      .eq("year", year),
    supabase
      .from("daily_headcount")
      .select("*")
      .gte("date_value", `${year}-01-01`)
      .lte("date_value", `${year}-12-31`)
      .order("date_value"),
    supabase
      .from("menu_items")
      .select("date, meal_type, name, description, per_capita_quantity")
      .eq("year", year)
      .order("date")
      .order("meal_type"),
    supabase
      .from("shelters")
      .select(
        `
        name,
        shelter_type,
        rv_length_ft,
        rv_amperage,
        max_occupants,
        shelter_assignments(
          status,
          profile:profiles!shelter_assignments_user_id_fkey(name)
        )
      `,
      )
      .eq("year", year)
      .order("shelter_type")
      .order("name"),
    supabase
      .from("shift_signups")
      .select(
        `
        status,
        profile:profiles!shift_signups_user_id_fkey(name, email),
        shift:shifts!shift_signups_shift_id_fkey!inner(
          year,
          shift_date,
          shift_type:shift_types!shifts_shift_type_id_fkey(name)
        )
      `,
      )
      .eq("status", "confirmed")
      .eq("shift.year", year),
  ]);

  throwIfQueryError("shift_types", shiftTypesResult.error);
  throwIfQueryError("member_camp_years", campYearsResult.error);
  throwIfQueryError("profiles", profilesResult.error);
  throwIfQueryError("shelter_assignments", sheltersAssignResult.error);
  throwIfQueryError("shift_signups (by shift type)", shiftSignupsResult.error);
  throwIfQueryError("member_dues_status", duesResult.error);
  throwIfQueryError("daily_headcount", headcountsResult.error);
  throwIfQueryError("menu_items", menuResult.error);
  throwIfQueryError("shelters", sheltersInfraResult.error);
  throwIfQueryError("shift_signups (flat)", shiftSignupsFlatResult.error);

  const shiftTypeNames = (shiftTypesResult.data ?? []).map((r) => r.name).filter(Boolean);

  const campYears = campYearsResult.data ?? [];
  const campYearMap = new Map(campYears.map((cy) => [cy.user_id, cy]));
  const allProfiles = profilesResult.data ?? [];
  const profiles = allProfiles.filter((p) => campYearMap.has(p.id));

  const allAssignments = sheltersAssignResult.data ?? [];
  const assignmentsByShelter = new Map<string, { user_id: string; name: string | null }[]>();
  for (const a of allAssignments) {
    if (!a.shelter_id) continue;
    const profile = a.profile as unknown as { name: string | null } | null;
    let group = assignmentsByShelter.get(a.shelter_id);
    if (!group) {
      group = [];
      assignmentsByShelter.set(a.shelter_id, group);
    }
    group.push({ user_id: a.user_id, name: profile?.name ?? null });
  }

  const duesMap = new Map((duesResult.data ?? []).map((d) => [d.user_id, d]));

  const shiftsByUser = new Map<string, Map<string, string[]>>();
  for (const signup of shiftSignupsResult.data ?? []) {
    const shift = signup.shift as unknown as {
      year: number;
      shift_date: string;
      shift_type: { name: string } | null;
    } | null;
    if (!shift?.shift_type?.name) continue;

    let userShifts = shiftsByUser.get(signup.user_id);
    if (!userShifts) {
      userShifts = new Map();
      shiftsByUser.set(signup.user_id, userShifts);
    }
    const typeName = shift.shift_type.name;
    let dates = userShifts.get(typeName);
    if (!dates) {
      dates = [];
      userShifts.set(typeName, dates);
    }
    dates.push(shift.shift_date);
  }

  const memberRows: SheetCellRow[] = profiles.map((p) => {
    const dues = duesMap.get(p.id);
    const userShifts = shiftsByUser.get(p.id);
    const campYear = campYearMap.get(p.id);

    const shelterAssignList = (p.shelter_assignments ?? []) as unknown as {
      status: string | null;
      shelter_id: string | null;
      is_owner: boolean | null;
      shelter: {
        name: string | null;
        shelter_type: string | null;
        rv_length_ft: number | null;
        year: number | null;
      } | null;
    }[];
    const assignment = shelterAssignList.find(
      (a) => a.status === "confirmed" && a.shelter != null && a.shelter.year === year,
    );
    const shelter = assignment?.shelter;

    let sharedWith = "";
    if (assignment?.shelter_id) {
      const coOccupants = assignmentsByShelter.get(assignment.shelter_id)?.filter((a) => a.user_id !== p.id) ?? [];
      sharedWith = coOccupants.map((a) => a.name ?? "Unknown").join(", ");
    }

    const formatShifts = (typeName: string) => {
      const dates = userShifts?.get(typeName);
      return dates?.sort().join(", ") ?? "";
    };

    const row: SheetCellRow = {
      Name: str(p.name),
      Email: str(p.email),
      "Phone Number": str(p.phone),
      "Playa Name": str(p.playa_name),
      "Dietary Restrictions": joinList(p.dietary_restrictions ?? undefined),
      "Other Allergies": str(p.other_allergies),
      "Has Epipen": str(p.has_epipen),
      "Emergency Contact (full)": str(p.emergency_contact),
      "Emergency Contact Name": str(p.emergency_contact_name),
      "Emergency Contact Phone": str(p.emergency_contact_phone),
      "Emergency Relationship": str(p.emergency_contact_relationship),
      "T-Shirt Size": str(p.tshirt_size),
      "Team Interests": joinList(p.team_interests ?? undefined),
      "Shift Capabilities": joinList(p.shift_capabilities ?? undefined),
      "Ticket Status": str(campYear?.ticket_status),
      "Arrival Date": str(campYear?.arrival_date),
      "Arrival Time": str(campYear?.arrival_time),
      "Departure Date": str(campYear?.departure_date),
      "Departure Time": str(campYear?.departure_time),
      "Transport (arrival)": str(campYear?.transport_mode),
      "Transport (departure)": str(campYear?.departure_transport_mode),
      "Attendance Response": str(campYear?.attendance_response),
      "Ticket Confirmation": str(campYear?.ticket_confirmation_number),
      "Ticket Notes": str(campYear?.ticket_notes),
      "Will Call Ticket": str(campYear?.has_will_call_ticket),
      "Vehicle Pass Status": str(campYear?.vehicle_pass_status),
      "Vehicle Pass Confirmation": str(campYear?.vehicle_pass_confirmation),
      "Build Week": str(campYear?.is_build_week),
      Strike: str(campYear?.is_strike),
      "Cook or Clean Preference": str(campYear?.cook_or_clean_preference),
      "Bike Type Preference": str(campYear?.bike_type_preference),
      "Wants Bike Rental": str(campYear?.wants_bike_rental),
      "Shelter Lead": assignment?.is_owner ? "Yes" : "",
      "Shelter Name": str(shelter?.name),
      "Shelter Type": str(shelter?.shelter_type),
      "Shelter Size (ft)": shelter?.rv_length_ft != null ? str(shelter.rv_length_ft) : "",
      "Shared with": sharedWith,
      "Base Dues Paid": dues?.has_paid_base_dues ? "Yes" : "No",
      "RV Dues Paid": dues?.has_paid_rv_dues ? "Yes" : "No",
      "Total Paid": dues?.total_paid != null ? str(dues.total_paid) : "",
      "Owns RV Shelter": dues?.owns_rv_shelter ? "Yes" : "No",
      "Dues RV Amperage": dues?.rv_amperage != null ? str(dues.rv_amperage) : "",
      "Dues RV Type": str(dues?.rv_type),
    };

    for (const typeName of shiftTypeNames) {
      row[`Shift: ${typeName}`] = formatShifts(typeName);
    }

    return row;
  });

  const dietaryRows: SheetCellRow[] = profiles
    .filter((p) => {
      if (typeof p.dietary_restrictions === "string") return p.dietary_restrictions.length > 0;
      return Array.isArray(p.dietary_restrictions) && p.dietary_restrictions.length > 0;
    })
    .map((p) => ({
      Name: str(p.name),
      Email: str(p.email),
      "Dietary Restrictions": joinList(p.dietary_restrictions ?? undefined),
    }))
    .sort((a, b) => String(a.Name).localeCompare(String(b.Name)));

  const headcountRows: SheetCellRow[] = (headcountsResult.data ?? []).map((h) => ({
    Date: str(h.date_value),
    "Total Present": h.total_present ?? "",
    "Unknown Dates": h.unknown_dates ?? "",
    "Projected Present": h.projected_present ?? "",
    Vegans: h.vegans ?? "",
    Vegetarians: h.vegetarians ?? "",
    "Gluten-Free": h.gluten_free ?? "",
    "Dairy-Free": h.dairy_free ?? "",
    "Nut Allergies": h.nut_allergies ?? "",
    "Shellfish Allergies": h.shellfish_allergies ?? "",
    "Egg Allergies": h.egg_allergies ?? "",
    "Wheat Allergies": h.wheat_allergies ?? "",
    "Other Restrictions": h.other_restrictions ?? "",
  }));

  const menuRows: SheetCellRow[] = (menuResult.data ?? []).map((m) => ({
    Date: str(m.date),
    Meal: str(m.meal_type),
    Item: str(m.name),
    Description: str(m.description),
    "Per Capita Qty": m.per_capita_quantity ?? "",
  }));

  const shelterInfra = sheltersInfraResult.data ?? [];
  const shelterRows: SheetCellRow[] = shelterInfra.map((s) => {
    const assignments = (s.shelter_assignments ?? []) as unknown as ShelterInfraAssignment[];
    const members = assignments
      .filter((a) => a.status === "confirmed")
      .map((a) => a.profile?.name ?? "Unknown")
      .join("; ");
    return {
      Name: str(s.name),
      Type: str(s.shelter_type),
      "RV Length (ft)": s.rv_length_ft ?? "",
      Amperage: s.rv_amperage ?? "",
      "Max Occupants": s.max_occupants ?? "",
      Members: members,
    };
  });

  const powerSummary = shelterInfra
    .filter((s) => isRvType(s.shelter_type as ShelterType) && s.rv_amperage)
    .reduce(
      (acc, s) => {
        const amp = s.rv_amperage as number;
        if (amp <= 30) acc.amp30 += 1;
        else if (amp <= 50) acc.amp50 += 1;
        else acc.amp100 += 1;
        return acc;
      },
      { amp30: 0, amp50: 0, amp100: 0 },
    );

  const powerRows: SheetCellRow[] = [
    { Amperage: "30 Amp", Count: powerSummary.amp30 },
    { Amperage: "50 Amp", Count: powerSummary.amp50 },
    { Amperage: "100 Amp", Count: powerSummary.amp100 },
  ];

  const shiftSignupRows: SheetCellRow[] = [];
  for (const signup of shiftSignupsFlatResult.data ?? []) {
    const shift = signup.shift as unknown as {
      year: number;
      shift_date: string;
      shift_type: { name: string } | null;
    } | null;
    if (!shift) continue;
    const prof = signup.profile as unknown as { name: string | null; email: string | null } | null;
    shiftSignupRows.push({
      Name: str(prof?.name),
      Email: str(prof?.email),
      "Shift Date": str(shift.shift_date),
      "Shift Type": str(shift.shift_type?.name),
      Status: str(signup.status),
    });
  }
  shiftSignupRows.sort((a, b) => String(a.Email).localeCompare(String(b.Email)));

  return [
    { sheetName: T.members, rows: memberRows },
    { sheetName: T.shifts, rows: shiftSignupRows },
    { sheetName: T.shelters, rows: shelterRows },
    { sheetName: T.power, rows: powerRows },
    { sheetName: T.headcount, rows: headcountRows },
    { sheetName: T.dietary, rows: dietaryRows },
    { sheetName: T.menu, rows: menuRows },
  ];
}
