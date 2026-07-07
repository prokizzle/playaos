"use server";

import { dbAdmin } from "@playa-os/db/client";
import {
  inventoryShoppingList,
  memberCampYears,
  memberDuesStatus,
  profiles,
  shelterAssignments,
  shiftSignups,
} from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { sheetdb } from "@playa-os/portal-data/sheetdb/client";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";
import { and, asc, eq } from "drizzle-orm";

/**
 * Sync active camper info to the shared Google Sheet via SheetDB.
 * Clears existing rows and writes current data (idempotent).
 */
export async function syncCamperInfoToSheets(): Promise<Result<{ rowCount: number }>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const apiId = process.env.SHEETDB_CAMPER_INFO_API_ID;
      if (!apiId) {
        throw new Error("SHEETDB_CAMPER_INFO_API_ID environment variable is not set");
      }

      const activeYear = await getActiveYear(orgId);
      if (!activeYear) throw new NotFoundError("active camp year");
      const year = activeYear.year;

      // Fetch all data in parallel
      const [campYears, allProfiles, allAssignments, allShiftSignups, allDues] = await Promise.all([
        dbAdmin.query.memberCampYears.findMany({
          columns: { userId: true, ticketStatus: true, arrivalDate: true, departureDate: true, wantsBikeRental: true },
          where: and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
        }),

        dbAdmin.query.profiles.findMany({
          columns: {
            id: true,
            name: true,
            email: true,
            phone: true,
            emergencyContactName: true,
            emergencyContactPhone: true,
          },
          where: eq(profiles.orgId, orgId),
          orderBy: [asc(profiles.name)],
        }),

        dbAdmin.query.shelterAssignments.findMany({
          columns: { userId: true, shelterId: true, isOwner: true },
          where: and(eq(shelterAssignments.orgId, orgId), eq(shelterAssignments.status, "confirmed")),
          with: {
            shelter: { columns: { id: true, name: true, shelterType: true, rvLengthFt: true } },
            profile: { columns: { name: true } },
          },
        }),

        dbAdmin.query.shiftSignups.findMany({
          columns: { userId: true },
          where: and(eq(shiftSignups.orgId, orgId), eq(shiftSignups.status, "confirmed")),
          with: {
            shift: {
              columns: { shiftDate: true },
              with: { shiftType: { columns: { name: true } } },
            },
          },
        }),

        dbAdmin
          .select({
            userId: memberDuesStatus.userId,
            hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues,
            totalPaid: memberDuesStatus.totalPaid,
          })
          .from(memberDuesStatus)
          .where(and(eq(memberDuesStatus.orgId, orgId), eq(memberDuesStatus.year, year))),
      ]);

      // Build camp year lookup and filter profiles to attending members only
      const campYearMap = new Map(campYears.map((cy) => [cy.userId, cy]));
      const attendingProfiles = allProfiles.filter((p) => campYearMap.has(p.id));

      // Build lookup maps
      const duesMap = new Map(allDues.map((d) => [d.userId, d]));

      // Group shift signups by user, then by shift type name
      const shiftsByUser = new Map<string, Map<string, string[]>>();
      for (const signup of allShiftSignups) {
        const shift = signup.shift as { shiftDate: string; shiftType: { name: string } } | null;
        if (!shift?.shiftType?.name) continue;

        let userShifts = shiftsByUser.get(signup.userId);
        if (!userShifts) {
          userShifts = new Map();
          shiftsByUser.set(signup.userId, userShifts);
        }
        const typeName = shift.shiftType.name;
        let dates = userShifts.get(typeName);
        if (!dates) {
          dates = [];
          userShifts.set(typeName, dates);
        }
        dates.push(shift.shiftDate);
      }

      // Group shelter assignments by shelter_id for "shared with" lookup
      const assignmentsByShelter = new Map<string, { userId: string; name: string | null }[]>();
      for (const a of allAssignments) {
        const profile = a.profile as { name: string | null } | null;
        let group = assignmentsByShelter.get(a.shelterId);
        if (!group) {
          group = [];
          assignmentsByShelter.set(a.shelterId, group);
        }
        group.push({ userId: a.userId, name: profile?.name ?? null });
      }

      // Build shelter assignment map by userId (first assignment)
      const assignmentByUser = new Map(allAssignments.map((a) => [a.userId, a]));

      // Map each profile to a sheet row
      const rows = attendingProfiles.map((p) => {
        const dues = duesMap.get(p.id);
        const userShifts = shiftsByUser.get(p.id);
        const campYear = campYearMap.get(p.id);

        const assignment = assignmentByUser.get(p.id);
        const shelter = assignment?.shelter as
          | { name: string | null; shelterType: string | null; rvLengthFt: number | null }
          | null
          | undefined;

        let sharedWith = "";
        if (assignment?.shelterId) {
          const coOccupants = assignmentsByShelter.get(assignment.shelterId)?.filter((a) => a.userId !== p.id) ?? [];
          sharedWith = coOccupants.map((a) => a.name ?? "Unknown").join(", ");
        }

        const formatShifts = (typeName: string) => {
          const dates = userShifts?.get(typeName);
          return dates?.sort().join(", ") ?? "";
        };

        return {
          Name: p.name ?? "",
          Email: p.email,
          "Phone Number": p.phone ?? "",
          "Emergency Contact": [p.emergencyContactName, p.emergencyContactPhone].filter(Boolean).join(" — "),
          "BM Tickets Secured": campYear?.ticketStatus ?? "",
          "SAPs Passes": "",
          "Arrival Date": campYear?.arrivalDate ?? "",
          "Departure Date": campYear?.departureDate ?? "",
          "Shelter Lead": assignment?.isOwner ? "Yes" : "",
          "Shelter Map Assignment": "",
          "Shelter Type": shelter?.shelterType ?? "",
          "Shelter Size": shelter?.rvLengthFt ? `${shelter.rvLengthFt} ft` : "",
          "Shared with": sharedWith,
          "Service Shift": formatShifts("Service"),
          "Cook Shift": formatShifts("Cook"),
          "Meal's Chef": "",
          "Clean/Serve Shift": formatShifts("Clean"),
          WAFFOLYMPICS: "",
          "Camp Shift": "",
          "Bicycle Rental": campYear?.wantsBikeRental ? "Yes" : "",
          "$ Paid?": dues?.hasPaidBaseDues ? "Yes" : "No",
        };
      });

      await sheetdb(apiId).sync(rows, `${year} Camp Roster`);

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
      const { orgId } = await requireAdminContext();

      const apiId = process.env.SHEETDB_PURCHASE_LIST_API_ID;
      if (!apiId) {
        throw new Error("SHEETDB_PURCHASE_LIST_API_ID environment variable is not set");
      }

      // V3: derive year for the target tab name from the camp's active year.
      const activeYear = await getActiveYear(orgId);
      if (!activeYear) throw new NotFoundError("active camp year");
      const year = activeYear.year;

      const items = await dbAdmin
        .select({
          name: inventoryShoppingList.name,
          category: inventoryShoppingList.category,
          quantityOnHand: inventoryShoppingList.quantityOnHand,
          quantityNeeded: inventoryShoppingList.quantityNeeded,
          quantityToBuy: inventoryShoppingList.quantityToBuy,
          unitCost: inventoryShoppingList.unitCost,
          estimatedCost: inventoryShoppingList.estimatedCost,
          purchaseUrl: inventoryShoppingList.purchaseUrl,
          notes: inventoryShoppingList.notes,
          location: inventoryShoppingList.location,
        })
        .from(inventoryShoppingList)
        .where(eq(inventoryShoppingList.orgId, orgId))
        .orderBy(asc(inventoryShoppingList.category), asc(inventoryShoppingList.name));

      const rows = items.map((item) => ({
        Item: item.name ?? "",
        Category: item.category ?? "",
        "Qty On Hand": item.quantityOnHand ?? 0,
        "Qty Needed": item.quantityNeeded ?? 0,
        "Qty to Buy": item.quantityToBuy ?? 0,
        "Unit Cost": item.unitCost ? `$${Number(item.unitCost).toFixed(2)}` : "",
        "Est. Total": item.estimatedCost ? `$${Number(item.estimatedCost).toFixed(2)}` : "",
        "Purchase URL": item.purchaseUrl ?? "",
        Location: item.location ?? "",
        Notes: item.notes ?? "",
      }));

      await sheetdb(apiId).sync(rows, `${year} - Need to Purchase?`);

      return { rowCount: rows.length };
    },
    { action: "syncPurchaseListToSheets" },
  );
}
