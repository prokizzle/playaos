import { TRPCError } from "@trpc/server";
import { and, eq, inArray, isNotNull } from "drizzle-orm";

import {
  inventoryItems,
  inventoryLocations,
  memberCampYears,
  menuItems,
  profiles,
  shelterAssignments,
  shelters,
  tasks,
  vendors,
} from "../../../../../packages/db/src/schema/schema.js";
import { adminProcedure, router } from "../trpc.js";

// ── CSV helpers (ported from admin/export/actions.ts) ──

function escapeCSV(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCSV(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const headerRow = headers.map(escapeCSV).join(",");
  const dataRows = rows.map((row) => row.map(escapeCSV).join(","));
  return [headerRow, ...dataRows].join("\n");
}

export interface ExportResult {
  filename: string;
  content: string;
  contentType: string;
}

/**
 * Exports router — CSV export packets for admin download.
 *
 * Source: src/app/(app)/(portal)/admin/export/actions.ts
 */
export const exportsRouter = router({
  /** Export Master Packet: roster with emergency contacts and vendor contracts. */
  exportMasterPacket: adminProcedure.mutation(async ({ ctx }): Promise<ExportResult> => {
    const year = new Date().getFullYear();

    const campYears = await ctx.db
      .select({
        userId: memberCampYears.userId,
        arrivalDate: memberCampYears.arrivalDate,
        departureDate: memberCampYears.departureDate,
      })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, ctx.orgId)));

    const attendingIds = campYears.map((cy) => cy.userId);
    const campYearMap = new Map(campYears.map((cy) => [cy.userId, cy]));

    const memberProfiles =
      attendingIds.length > 0
        ? await ctx.db
            .select({
              id: profiles.id,
              name: profiles.name,
              email: profiles.email,
              phone: profiles.phone,
              emergencyContact: profiles.emergencyContact,
              dietaryRestrictions: profiles.dietaryRestrictions,
            })
            .from(profiles)
            .where(and(inArray(profiles.id, attendingIds), eq(profiles.orgId, ctx.orgId)))
            .orderBy(profiles.name)
        : [];

    const vendorList = await ctx.db
      .select({
        name: vendors.name,
        serviceType: vendors.serviceType,
        contactName: vendors.contactName,
        contactEmail: vendors.contactEmail,
        contactPhone: vendors.contactPhone,
        contractUrl: vendors.contractUrl,
        notes: vendors.notes,
      })
      .from(vendors)
      .where(and(eq(vendors.year, year), eq(vendors.orgId, ctx.orgId)))
      .orderBy(vendors.name);

    const rosterHeaders = [
      "Name",
      "Email",
      "Phone",
      "Arrival",
      "Departure",
      "Emergency Contact",
      "Dietary Restrictions",
    ];
    const rosterRows = memberProfiles.map((m) => {
      const cy = campYearMap.get(m.id);
      return [
        m.name,
        m.email,
        m.phone,
        cy?.arrivalDate,
        cy?.departureDate,
        m.emergencyContact,
        Array.isArray(m.dietaryRestrictions) ? m.dietaryRestrictions.join(", ") : m.dietaryRestrictions,
      ];
    });
    const rosterCSV = toCSV(rosterHeaders, rosterRows);

    const vendorHeaders = ["Vendor", "Service Type", "Contact", "Email", "Phone", "Contract URL", "Notes"];
    const vendorRows = vendorList.map((v) => [
      v.name,
      v.serviceType,
      v.contactName,
      v.contactEmail,
      v.contactPhone,
      v.contractUrl,
      v.notes,
    ]);
    const vendorCSV = toCSV(vendorHeaders, vendorRows);

    const content = `=== MEMBER ROSTER ===\n${rosterCSV}\n\n=== VENDOR CONTRACTS ===\n${vendorCSV}`;
    return { filename: `master-packet-${year}.csv`, content, contentType: "text/csv" };
  }),

  /** Export Kitchen Packet: daily headcount matrix and dietary reports. */
  exportKitchenPacket: adminProcedure.mutation(async ({ ctx }): Promise<ExportResult> => {
    const year = new Date().getFullYear();

    const attendingCampYears = await ctx.db
      .select({ userId: memberCampYears.userId })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, ctx.orgId)));
    const attendingUserIds = attendingCampYears.map((cy) => cy.userId);

    const members =
      attendingUserIds.length > 0
        ? await ctx.db
            .select({ name: profiles.name, dietaryRestrictions: profiles.dietaryRestrictions })
            .from(profiles)
            .where(
              and(
                inArray(profiles.id, attendingUserIds),
                eq(profiles.orgId, ctx.orgId),
                isNotNull(profiles.dietaryRestrictions),
              ),
            )
            .orderBy(profiles.name)
        : [];

    const menuItemsList = await ctx.db
      .select({
        date: menuItems.date,
        mealType: menuItems.mealType,
        name: menuItems.name,
        description: menuItems.description,
        perCapitaQuantity: menuItems.perCapitaQuantity,
      })
      .from(menuItems)
      .where(and(eq(menuItems.year, year), eq(menuItems.orgId, ctx.orgId)))
      .orderBy(menuItems.date, menuItems.mealType);

    const dietaryHeaders = ["Name", "Dietary Restrictions"];
    const dietaryRows = members.map((m) => [
      m.name,
      Array.isArray(m.dietaryRestrictions) ? m.dietaryRestrictions.join(", ") : m.dietaryRestrictions,
    ]);
    const dietaryCSV = toCSV(dietaryHeaders, dietaryRows);

    const menuHeaders = ["Date", "Meal", "Item", "Description", "Per Capita Qty"];
    const menuRows = menuItemsList.map((m) => [m.date, m.mealType, m.name, m.description, m.perCapitaQuantity]);
    const menuCSV = toCSV(menuHeaders, menuRows);

    // Note: Daily headcount view (dailyHeadcount) is not directly available via Drizzle in the API service.
    // The headcount section is omitted; it will be added when the view is migrated.
    const content = `=== DIETARY RESTRICTIONS ===\n${dietaryCSV}\n\n=== MENU ITEMS ===\n${menuCSV}`;
    return { filename: `kitchen-packet-${year}.csv`, content, contentType: "text/csv" };
  }),

  /** Export Infrastructure Packet: power grid load sheets and shelter/RV maps. */
  exportInfrastructurePacket: adminProcedure.mutation(async ({ ctx }): Promise<ExportResult> => {
    const year = new Date().getFullYear();

    const shelterList = await ctx.db
      .select({
        id: shelters.id,
        name: shelters.name,
        shelterType: shelters.shelterType,
        rvLengthFt: shelters.rvLengthFt,
        rvAmperage: shelters.rvAmperage,
        maxOccupants: shelters.maxOccupants,
      })
      .from(shelters)
      .where(and(eq(shelters.year, year), eq(shelters.orgId, ctx.orgId)))
      .orderBy(shelters.shelterType, shelters.name);

    const shelterIds = shelterList.map((s) => s.id);
    const assignmentsList =
      shelterIds.length > 0
        ? await ctx.db
            .select({
              shelterId: shelterAssignments.shelterId,
              profileName: profiles.name,
            })
            .from(shelterAssignments)
            .innerJoin(profiles, eq(shelterAssignments.userId, profiles.id))
            .where(and(inArray(shelterAssignments.shelterId, shelterIds), eq(shelterAssignments.orgId, ctx.orgId)))
        : [];

    const assignmentsByShelter = new Map<string, string[]>();
    for (const a of assignmentsList) {
      const list = assignmentsByShelter.get(a.shelterId) ?? [];
      list.push(a.profileName ?? "Unknown");
      assignmentsByShelter.set(a.shelterId, list);
    }

    const shelterHeaders = ["Name", "Type", "RV Length (ft)", "Amperage", "Max Occupants", "Members"];
    const shelterRows = shelterList.map((s) => {
      const memberNames = assignmentsByShelter.get(s.id)?.join("; ") || "";
      return [s.name, s.shelterType, s.rvLengthFt, s.rvAmperage, s.maxOccupants, memberNames];
    });
    const shelterCSV = toCSV(shelterHeaders, shelterRows);

    // Power grid summary
    const RV_TYPES = ["rv_30amp", "rv_50amp", "rv_100amp", "rv", "trailer"];
    const powerSummary = shelterList
      .filter((s) => RV_TYPES.includes(s.shelterType as string) && s.rvAmperage)
      .reduce(
        (acc, s) => {
          const amp = s.rvAmperage as number;
          if (amp <= 30) acc.amp30 += 1;
          else if (amp <= 50) acc.amp50 += 1;
          else acc.amp100 += 1;
          return acc;
        },
        { amp30: 0, amp50: 0, amp100: 0 },
      );

    const powerHeaders = ["Amperage", "Count"];
    const powerRows = [
      ["30 Amp", powerSummary.amp30],
      ["50 Amp", powerSummary.amp50],
      ["100 Amp", powerSummary.amp100],
    ];
    const powerCSV = toCSV(powerHeaders, powerRows);

    const content = `=== SHELTER LIST ===\n${shelterCSV}\n\n=== POWER REQUIREMENTS ===\n${powerCSV}`;
    return { filename: `infrastructure-packet-${year}.csv`, content, contentType: "text/csv" };
  }),

  /** Export Build/Strike Packet: container loading manifests and task lists. */
  exportBuildStrikePacket: adminProcedure.mutation(async ({ ctx }): Promise<ExportResult> => {
    const year = new Date().getFullYear();

    const taskList = await ctx.db
      .select({
        title: tasks.title,
        description: tasks.description,
        phase: tasks.phase,
        team: tasks.team,
        dueDate: tasks.dueDate,
        minPeopleRequired: tasks.minPeopleRequired,
        isSafetyCritical: tasks.isSafetyCritical,
      })
      .from(tasks)
      .where(and(eq(tasks.year, year), eq(tasks.orgId, ctx.orgId), inArray(tasks.phase, ["build_week", "strike"])))
      .orderBy(tasks.dueDate, tasks.phase);

    const inventory = await ctx.db
      .select({
        name: inventoryItems.name,
        category: inventoryItems.category,
        quantityOnHand: inventoryItems.quantityOnHand,
        locationName: inventoryLocations.name,
        packingPriority: inventoryItems.packingPriority,
        loadLast: inventoryItems.loadLast,
      })
      .from(inventoryItems)
      .leftJoin(
        inventoryLocations,
        and(eq(inventoryLocations.id, inventoryItems.locationId), eq(inventoryLocations.orgId, ctx.orgId)),
      )
      .where(eq(inventoryItems.orgId, ctx.orgId))
      .orderBy(inventoryLocations.name, inventoryItems.packingPriority, inventoryItems.name);

    const taskHeaders = ["Task", "Description", "Phase", "Team", "Due Date", "Min People", "Safety Critical"];
    const taskRows = taskList.map((t) => [
      t.title,
      t.description,
      t.phase,
      t.team,
      t.dueDate,
      t.minPeopleRequired,
      t.isSafetyCritical ? "YES" : "",
    ]);
    const taskCSV = toCSV(taskHeaders, taskRows);

    const inventoryHeaders = ["Item", "Category", "Qty", "Location", "Pack Priority", "Load Last"];
    const inventoryRows = inventory.map((i) => [
      i.name,
      i.category,
      i.quantityOnHand,
      i.locationName ?? "",
      i.packingPriority,
      i.loadLast ? "YES" : "",
    ]);
    const inventoryCSV = toCSV(inventoryHeaders, inventoryRows);

    const content = `=== BUILD/STRIKE TASKS ===\n${taskCSV}\n\n=== INVENTORY MANIFEST ===\n${inventoryCSV}`;
    return { filename: `build-strike-packet-${year}.csv`, content, contentType: "text/csv" };
  }),

  /** Export all packets at once. */
  exportAllPackets: adminProcedure.mutation(async () => {
    // Note: We can't easily call sibling procedures from within a procedure,
    // so we inline the logic. For now, return a placeholder that the client
    // can use to call individual export endpoints.
    // TODO: Refactor to share export logic via helper functions.
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message:
        "Use individual export endpoints (exportMasterPacket, exportKitchenPacket, exportInfrastructurePacket, exportBuildStrikePacket) instead",
    });
  }),
});
