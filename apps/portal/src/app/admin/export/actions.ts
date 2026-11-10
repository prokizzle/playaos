"use server";

import { dbAdmin } from "@playa-os/db/client";
import {
  inventoryItems,
  inventoryLocations,
  menuItems,
  profiles,
  shelterAssignments,
  shelters,
  tasks,
  vendors,
} from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { isRvType, type ShelterType } from "@playa-os/portal-data/contracts/shelters";
import { and, asc, eq, inArray } from "drizzle-orm";

import { resolveAdminReadScope } from "@/lib/admin-rendered-scope";
import type { RenderableEventScope } from "@/lib/request-event-scope";
import { listScopeAttendees } from "@/lib/scope-attendees";

import {
  inventoryScopeWhere,
  menuScopeWhere,
  scopeHeadcounts,
  shelterExportWhere,
  taskScopeWhere,
  vendorScopeWhere,
} from "./export-scope";

interface ExportResult {
  filename: string;
  content: string;
  contentType: string;
}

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

/** The file-name suffix: the event's slug, or the annual year. */
function scopeLabel(scope: RenderableEventScope): string {
  return scope.kind === "event" ? scope.event.slug : String(scope.year);
}

/** Restrictions to print: an event participation's own, else the profile's. */
function dietaryText(restrictions: string[] | string | null | undefined): string | null | undefined {
  return Array.isArray(restrictions) ? restrictions.join(", ") : restrictions;
}

/**
 * Export Master Packet: Roster with emergency contacts and vendor contracts
 */
export async function exportMasterPacket(scopeToken: string): Promise<ExportResult> {
  const caller = await requireAdminContext();
  const { orgId } = caller;
  const scope = await resolveAdminReadScope(caller, scopeToken);

  // The scope's attendees with their travel dates: the event's participants, or the year's rows.
  const attendees = await listScopeAttendees(orgId, scope);
  const attendingIds = attendees.map((a) => a.profileId);
  const attendeeMap = new Map(attendees.map((a) => [a.profileId, a]));

  // Fetch member profiles for attending members
  const memberProfiles =
    attendingIds.length > 0
      ? await dbAdmin
          .select({
            id: profiles.id,
            name: profiles.name,
            email: profiles.email,
            phone: profiles.phone,
            emergencyContact: profiles.emergencyContact,
            dietaryRestrictions: profiles.dietaryRestrictions,
          })
          .from(profiles)
          .where(and(inArray(profiles.id, attendingIds), eq(profiles.orgId, orgId)))
          .orderBy(profiles.name)
      : [];

  // Fetch vendors
  const vendorList = await dbAdmin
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
    .where(vendorScopeWhere(orgId, scope))
    .orderBy(vendors.name);

  // Build roster CSV
  const rosterHeaders = ["Name", "Email", "Phone", "Arrival", "Departure", "Emergency Contact", "Dietary Restrictions"];

  const rosterRows = memberProfiles.map((m) => {
    const attendee = attendeeMap.get(m.id);
    // Null is unanswered: fall back to the profile. An explicit empty answer still overrides it.
    const restrictions = attendee?.dietaryRestrictions ?? m.dietaryRestrictions;
    return [
      m.name,
      m.email,
      m.phone,
      attendee?.arrivalDate,
      attendee?.departureDate,
      m.emergencyContact,
      dietaryText(restrictions),
    ];
  });

  const rosterCSV = toCSV(rosterHeaders, rosterRows);

  // Build vendors CSV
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

  // Combine into one file
  const content = `=== MEMBER ROSTER ===\n${rosterCSV}\n\n=== VENDOR CONTRACTS ===\n${vendorCSV}`;

  return {
    filename: `master-packet-${scopeLabel(scope)}.csv`,
    content,
    contentType: "text/csv",
  };
}

/**
 * Export Kitchen Packet: Daily headcount matrix and dietary reports
 */
export async function exportKitchenPacket(scopeToken: string): Promise<ExportResult> {
  const caller = await requireAdminContext();
  const { orgId } = caller;
  const scope = await resolveAdminReadScope(caller, scopeToken);

  const [headcounts, attendees] = await Promise.all([scopeHeadcounts(orgId, scope), listScopeAttendees(orgId, scope)]);
  const attendeeMap = new Map(attendees.map((a) => [a.profileId, a]));
  const attendingUserIds = attendees.map((a) => a.profileId);

  // Restrictions per attendee: the event participation's own on the event path, else the profile's.
  const attendeeProfiles =
    attendingUserIds.length > 0
      ? await dbAdmin
          .select({ id: profiles.id, name: profiles.name, dietaryRestrictions: profiles.dietaryRestrictions })
          .from(profiles)
          .where(and(inArray(profiles.id, attendingUserIds), eq(profiles.orgId, orgId)))
          .orderBy(profiles.name)
      : [];
  const members = attendeeProfiles
    .map((p) => {
      const own = attendeeMap.get(p.id)?.dietaryRestrictions;
      return { name: p.name, dietaryRestrictions: own ?? p.dietaryRestrictions };
    })
    .filter((m) => m.dietaryRestrictions !== null && m.dietaryRestrictions !== undefined);

  // Fetch menu items
  const menuItemsList = await dbAdmin
    .select({
      date: menuItems.date,
      mealType: menuItems.mealType,
      name: menuItems.name,
      description: menuItems.description,
      perCapitaQuantity: menuItems.perCapitaQuantity,
    })
    .from(menuItems)
    .where(menuScopeWhere(orgId, scope))
    .orderBy(menuItems.date, menuItems.mealType);

  // Build headcount CSV
  const headcountHeaders = [
    "Date",
    "Total Present",
    "Vegans",
    "Vegetarians",
    "Gluten-Free",
    "Dairy-Free",
    "Nut Allergies",
  ];
  const headcountRows = headcounts.map((h) => [
    h.dateValue,
    h.totalPresent,
    h.vegans,
    h.vegetarians,
    h.glutenFree,
    h.dairyFree,
    h.nutAllergies,
  ]);
  const headcountCSV = toCSV(headcountHeaders, headcountRows);

  // Build dietary CSV
  const dietaryHeaders = ["Name", "Dietary Restrictions"];
  const dietaryRows = members.map((m) => [m.name, dietaryText(m.dietaryRestrictions)]);
  const dietaryCSV = toCSV(dietaryHeaders, dietaryRows);

  // Build menu CSV
  const menuHeaders = ["Date", "Meal", "Item", "Description", "Per Capita Qty"];
  const menuRows = menuItemsList.map((m) => [m.date, m.mealType, m.name, m.description, m.perCapitaQuantity]);
  const menuCSV = toCSV(menuHeaders, menuRows);

  const content = `=== DAILY HEADCOUNT ===\n${headcountCSV}\n\n=== DIETARY RESTRICTIONS ===\n${dietaryCSV}\n\n=== MENU ITEMS ===\n${menuCSV}`;

  return {
    filename: `kitchen-packet-${scopeLabel(scope)}.csv`,
    content,
    contentType: "text/csv",
  };
}

/**
 * Export Infrastructure Packet: Power grid load sheets and shelter/RV maps
 */
export async function exportInfrastructurePacket(scopeToken: string): Promise<ExportResult> {
  const caller = await requireAdminContext();
  const { orgId } = caller;
  const scope = await resolveAdminReadScope(caller, scopeToken);

  // Fetch shelters
  const shelterList = await dbAdmin
    .select({
      id: shelters.id,
      name: shelters.name,
      shelterType: shelters.shelterType,
      rvLengthFt: shelters.rvLengthFt,
      rvAmperage: shelters.rvAmperage,
      maxOccupants: shelters.maxOccupants,
    })
    .from(shelters)
    .where(and(shelterExportWhere(scope), eq(shelters.orgId, orgId)))
    .orderBy(shelters.shelterType, shelters.name);

  // Get shelter assignments with profile names
  const shelterIds = shelterList.map((s) => s.id);
  const assignmentsList =
    shelterIds.length > 0
      ? await dbAdmin
          .select({
            shelterId: shelterAssignments.shelterId,
            profileName: profiles.name,
          })
          .from(shelterAssignments)
          .innerJoin(profiles, eq(shelterAssignments.userId, profiles.id))
          .where(and(inArray(shelterAssignments.shelterId, shelterIds), eq(shelterAssignments.orgId, orgId)))
      : [];

  // Group assignments by shelter
  const assignmentsByShelter = new Map<string, string[]>();
  for (const a of assignmentsList) {
    const list = assignmentsByShelter.get(a.shelterId) ?? [];
    list.push(a.profileName ?? "Unknown");
    assignmentsByShelter.set(a.shelterId, list);
  }

  // Build shelter list CSV
  const shelterHeaders = ["Name", "Type", "RV Length (ft)", "Amperage", "Max Occupants", "Members"];
  const shelterRows = shelterList.map((s) => {
    const memberNames = assignmentsByShelter.get(s.id)?.join("; ") || "";
    return [s.name, s.shelterType, s.rvLengthFt, s.rvAmperage, s.maxOccupants, memberNames];
  });
  const shelterCSV = toCSV(shelterHeaders, shelterRows);

  // Calculate power grid summary
  const powerSummary = shelterList
    .filter((s) => isRvType(s.shelterType as ShelterType) && s.rvAmperage)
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

  return {
    filename: `infrastructure-packet-${scopeLabel(scope)}.csv`,
    content,
    contentType: "text/csv",
  };
}

/**
 * Export Build/Strike Packet: Container loading manifests and task lists
 */
export async function exportBuildStrikePacket(scopeToken: string): Promise<ExportResult> {
  const caller = await requireAdminContext();
  const { orgId } = caller;
  const scope = await resolveAdminReadScope(caller, scopeToken);

  // Fetch build/strike tasks
  const taskList = await dbAdmin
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
    .where(and(taskScopeWhere(orgId, scope), inArray(tasks.phase, ["build_week", "strike"])))
    .orderBy(tasks.dueDate, tasks.phase);

  // Fetch inventory by location (for container manifests)
  const inventory = await dbAdmin
    .select({
      name: inventoryItems.name,
      category: inventoryItems.category,
      quantityOnHand: inventoryItems.quantityOnHand,
      location: inventoryLocations.slug,
      packingPriority: inventoryItems.packingPriority,
      loadLast: inventoryItems.loadLast,
    })
    .from(inventoryItems)
    .innerJoin(
      inventoryLocations,
      and(eq(inventoryItems.locationId, inventoryLocations.id), eq(inventoryLocations.orgId, orgId)),
    )
    .where(inventoryScopeWhere(orgId, scope))
    .orderBy(asc(inventoryLocations.sortOrder), asc(inventoryItems.packingPriority), asc(inventoryItems.name));

  // Build tasks CSV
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

  // Build inventory manifest CSV
  const inventoryHeaders = ["Item", "Category", "Qty", "Location", "Pack Priority", "Load Last"];
  const inventoryRows = inventory.map((i) => [
    i.name,
    i.category,
    i.quantityOnHand,
    i.location,
    i.packingPriority,
    i.loadLast ? "YES" : "",
  ]);
  const inventoryCSV = toCSV(inventoryHeaders, inventoryRows);

  const content = `=== BUILD/STRIKE TASKS ===\n${taskCSV}\n\n=== INVENTORY MANIFEST ===\n${inventoryCSV}`;

  return {
    filename: `build-strike-packet-${scopeLabel(scope)}.csv`,
    content,
    contentType: "text/csv",
  };
}

/**
 * Export all packets
 */
export async function exportAllPackets(scopeToken: string): Promise<ExportResult[]> {
  const [master, kitchen, infrastructure, buildStrike] = await Promise.all([
    exportMasterPacket(scopeToken),
    exportKitchenPacket(scopeToken),
    exportInfrastructurePacket(scopeToken),
    exportBuildStrikePacket(scopeToken),
  ]);

  return [master, kitchen, infrastructure, buildStrike];
}
