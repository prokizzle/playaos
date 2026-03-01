"use server";

import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { Result } from "@/lib/errors/result";
import { sheetdb } from "@/lib/sheetdb/client";
import { createClient } from "@/lib/supabase/server";

/**
 * Sync active camper info to the shared Google Sheet via SheetDB.
 * Clears existing rows and writes current Supabase data (idempotent).
 */
export async function syncCamperInfoToSheets(): Promise<Result<{ rowCount: number }>> {
  return withErrorHandling(
    async () => {
      await requireAuth();

      const apiId = process.env.SHEETDB_CAMPER_INFO_API_ID;
      if (!apiId) {
        throw new Error("SHEETDB_CAMPER_INFO_API_ID environment variable is not set");
      }

      const supabase = await createClient();
      const year = new Date().getFullYear();

      // Fetch all data in parallel — each query is simple and independent
      const [campYearsResult, profilesResult, sheltersResult, shiftsResult, duesResult] = await Promise.all([
        // Year-scoped fields from member_camp_years (row exists = attending)
        supabase
          .from("member_camp_years")
          .select("user_id, ticket_status, arrival_date, departure_date, wants_bike_rental")
          .eq("year", year),

        supabase
          .from("profiles")
          .select(`
          id,
          name,
          email,
          phone,
          emergency_contact_name,
          emergency_contact_phone,
          shelter_assignments(
            shelter_id,
            is_owner,
            shelter:shelters!shelter_assignments_shelter_id_fkey(
              name,
              shelter_type,
              rv_length_ft
            )
          )
        `)
          .order("name"),

        // Get all shelters with their assignments for "shared with" lookup
        supabase
          .from("shelter_assignments")
          .select(`
          user_id,
          shelter_id,
          is_owner,
          shelter:shelters!shelter_assignments_shelter_id_fkey(name),
          profile:profiles!shelter_assignments_user_id_fkey(name)
        `)
          .eq("status", "confirmed"),

        // Get shift signups with shift type names
        supabase
          .from("shift_signups")
          .select(`
          user_id,
          shift:shifts!shift_signups_shift_id_fkey(
            shift_date,
            shift_type:shift_types!shifts_shift_type_id_fkey(name)
          )
        `)
          .eq("status", "confirmed"),

        // Get dues status
        supabase
          .from("member_dues_status")
          .select("user_id, has_paid_base_dues, total_paid")
          .eq("year", year),
      ]);

      const campYears = campYearsResult.data ?? [];
      const allProfiles = profilesResult.data ?? [];
      const allAssignments = sheltersResult.data ?? [];
      const allShifts = shiftsResult.data ?? [];
      const allDues = duesResult.data ?? [];

      // Build camp year lookup and filter profiles to attending members only
      const campYearMap = new Map(campYears.map((cy) => [cy.user_id, cy]));
      const profiles = allProfiles.filter((p) => campYearMap.has(p.id));

      // Build lookup maps for O(1) access
      const duesMap = new Map(allDues.map((d) => [d.user_id, d]));

      // Group shift signups by user, then by shift type name
      const shiftsByUser = new Map<string, Map<string, string[]>>();
      for (const signup of allShifts) {
        const shift = signup.shift as { shift_date: string; shift_type: { name: string } } | null;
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

      // Group shelter assignments by shelter_id for "shared with" lookup
      const assignmentsByShelter = new Map<string, { user_id: string; name: string | null }[]>();
      for (const a of allAssignments) {
        const profile = a.profile as { name: string | null } | null;
        let group = assignmentsByShelter.get(a.shelter_id);
        if (!group) {
          group = [];
          assignmentsByShelter.set(a.shelter_id, group);
        }
        group.push({
          user_id: a.user_id,
          name: profile?.name ?? null,
        });
      }

      // Map each profile to a sheet row
      const rows = profiles.map((p) => {
        const dues = duesMap.get(p.id);
        const userShifts = shiftsByUser.get(p.id);
        const campYear = campYearMap.get(p.id);

        // Get shelter info from the profile's assignment
        const assignment = p.shelter_assignments?.[0] as
          | {
              shelter_id: string;
              is_owner: boolean | null;
              shelter: { name: string | null; shelter_type: string | null; rv_length_ft: number | null } | null;
            }
          | undefined;
        const shelter = assignment?.shelter;

        // Find co-occupants (other people assigned to the same shelter)
        let sharedWith = "";
        if (assignment?.shelter_id) {
          const coOccupants = assignmentsByShelter.get(assignment.shelter_id)?.filter((a) => a.user_id !== p.id) ?? [];
          sharedWith = coOccupants.map((a) => a.name ?? "Unknown").join(", ");
        }

        // Format shift info by type
        const formatShifts = (typeName: string) => {
          const dates = userShifts?.get(typeName);
          return dates?.sort().join(", ") ?? "";
        };

        return {
          Name: p.name ?? "",
          Email: p.email,
          "Phone Number": p.phone ?? "",
          "Emergency Contact": [p.emergency_contact_name, p.emergency_contact_phone].filter(Boolean).join(" — "),
          "BM Tickets Secured": campYear?.ticket_status ?? "",
          "SAPs Passes": "",
          "Arrival Date": campYear?.arrival_date ?? "",
          "Departure Date": campYear?.departure_date ?? "",
          "Shelter Lead": assignment?.is_owner ? "Yes" : "",
          "Shelter Map Assignment": "",
          "Shelter Type": shelter?.shelter_type ?? "",
          "Shelter Size": shelter?.rv_length_ft ? `${shelter.rv_length_ft} ft` : "",
          "Shared with": sharedWith,
          "Service Shift": formatShifts("Service"),
          "Cook Shift": formatShifts("Cook"),
          "Meal's Chef": "",
          "Clean/Serve Shift": formatShifts("Clean"),
          WAFFOLYMPICS: "",
          "Camp Shift": "",
          "Bicycle Rental": campYear?.wants_bike_rental ? "Yes" : "",
          "$ Paid?": dues?.has_paid_base_dues ? "Yes" : "No",
        };
      });

      await sheetdb(apiId).sync(rows, "2025 Camp Roster");

      return { rowCount: rows.length };
    },
    { action: "syncCamperInfoToSheets" },
  );
}

/**
 * Sync inventory shopping list to the shared purchase list Google Sheet via SheetDB.
 * Pushes items that need purchasing with expanded columns (category, qty, cost, URL).
 */
export async function syncPurchaseListToSheets(): Promise<Result<{ rowCount: number }>> {
  return withErrorHandling(
    async () => {
      await requireAuth();

      const apiId = process.env.SHEETDB_PURCHASE_LIST_API_ID;
      if (!apiId) {
        throw new Error("SHEETDB_PURCHASE_LIST_API_ID environment variable is not set");
      }

      const supabase = await createClient();

      const { data: items, error } = await supabase
        .from("inventory_shopping_list")
        .select(
          "name, category, quantity_on_hand, quantity_needed, quantity_to_buy, unit_cost, estimated_cost, purchase_url, notes, location",
        )
        .order("category")
        .order("name");

      if (error) throw error;

      const rows = (items ?? []).map((item) => ({
        Item: item.name ?? "",
        Category: item.category ?? "",
        "Qty On Hand": item.quantity_on_hand ?? 0,
        "Qty Needed": item.quantity_needed ?? 0,
        "Qty to Buy": item.quantity_to_buy ?? 0,
        "Unit Cost": item.unit_cost ? `$${Number(item.unit_cost).toFixed(2)}` : "",
        "Est. Total": item.estimated_cost ? `$${Number(item.estimated_cost).toFixed(2)}` : "",
        "Purchase URL": item.purchase_url ?? "",
        Location: item.location ?? "",
        Notes: item.notes ?? "",
      }));

      await sheetdb(apiId).sync(rows, "2025 - Need to Purchase?");

      return { rowCount: rows.length };
    },
    { action: "syncPurchaseListToSheets" },
  );
}
