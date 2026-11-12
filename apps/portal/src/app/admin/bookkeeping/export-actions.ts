"use server";

import { getCampYearLedger } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  feeTiers,
  inventoryItems,
  memberCampYears,
  menuItems,
  profiles,
  scholarships,
  shelterAssignments,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
  tasks,
} from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { getCampFeatures } from "@playa-os/portal-data/config/camp";
import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { and, asc, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";

export interface ExportTab {
  name: string;
  headers: string[];
  rows: (string | number | boolean | null | undefined)[][];
}

/**
 * A camp-year row, by the year summary cards' membership rule: an annual row of the year (no event),
 * or a row of one of the year's events, whatever year it carries. Each row matches once
 * (playa-0i3qp.11.3.23).
 */
function inCampYear(yearColumn: AnyPgColumn, eventColumn: AnyPgColumn, year: number, eventIds: string[]): SQL {
  const annual = and(eq(yearColumn, year), isNull(eventColumn)) as SQL;
  return eventIds.length > 0 ? (or(annual, inArray(eventColumn, eventIds)) as SQL) : annual;
}

/**
 * Aggregate all year data for export across admin domains.
 * Returns an array of tabs, each with headers and rows.
 */
export async function getYearExportData(orgId: string, year: number): Promise<ExportTab[]> {
  // "use server" exports are directly RPC-invocable, so this must guard
  // independently of the API route. Require an authenticated admin with the
  // finance role, and refuse to export any org other than the caller's
  // authenticated org (prevents cross-tenant data exfiltration). (PLA-517)
  const ctx = await requireAdminContext();
  if (ctx.orgId !== orgId) {
    throw new ForbiddenError("Cannot export data for another organization");
  }
  if (!(await hasAdminRole("finance"))) {
    throw new ForbiddenError("Finance role required");
  }

  const features = getCampFeatures();
  const tabs: ExportTab[] = [];

  // Dues, budget and vendor rows: annual rows plus every event of the camp year, each once, so the
  // workbook's totals reconcile with the year summary cards. Its events scope the event-aware tabs.
  const ledger = await getCampYearLedger(orgId, year);
  const eventIds = ledger.events.map((event) => event.id);

  const [
    memberRows,
    campYearRows,
    feeTierRows,
    scholarshipRows,
    shelterRows,
    inventoryRows,
    shiftTypeRows,
    shiftRows,
    taskRows,
    menuRows,
  ] = await Promise.all([
    dbAdmin.query.profiles.findMany({
      where: eq(profiles.orgId, orgId),
      columns: { id: true, name: true, email: true, phone: true, role: true, status: true },
      orderBy: [asc(profiles.name)],
    }),

    dbAdmin.query.memberCampYears.findMany({
      where: and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
      columns: { userId: true, arrivalDate: true, departureDate: true, ticketStatus: true },
    }),

    dbAdmin.query.feeTiers.findMany({
      where: and(eq(feeTiers.orgId, orgId), inCampYear(feeTiers.year, feeTiers.eventId, year, eventIds)),
      columns: { eventId: true, displayName: true, name: true, amount: true, isActive: true, guideline: true },
      orderBy: [asc(feeTiers.displayName)],
    }),

    dbAdmin.query.scholarships.findMany({
      where: and(eq(scholarships.orgId, orgId), inCampYear(scholarships.year, scholarships.eventId, year, eventIds)),
      columns: { eventId: true, userId: true, discountAmount: true, reason: true, status: true, createdAt: true },
    }),

    dbAdmin.query.shelters.findMany({
      where: and(eq(shelters.orgId, orgId), inCampYear(shelters.year, shelters.eventId, year, eventIds)),
      columns: {
        id: true,
        eventId: true,
        name: true,
        shelterType: true,
        rvLengthFt: true,
        rvAmperage: true,
        maxOccupants: true,
      },
      orderBy: [asc(shelters.name)],
    }),

    // Inventory has no event: it stays the year's.
    dbAdmin.query.inventoryItems.findMany({
      where: and(eq(inventoryItems.year, year), eq(inventoryItems.orgId, orgId)),
      columns: { name: true, category: true, quantityOnHand: true, quantityNeeded: true },
      with: { inventoryLocation: { columns: { name: true } } },
      orderBy: [asc(inventoryItems.name)],
    }),

    dbAdmin.query.shiftTypes.findMany({
      where: eq(shiftTypes.orgId, orgId),
      columns: { id: true, name: true },
    }),

    dbAdmin.query.shifts.findMany({
      where: and(eq(shifts.orgId, orgId), inCampYear(shifts.year, shifts.eventId, year, eventIds)),
      columns: {
        id: true,
        eventId: true,
        shiftTypeId: true,
        shiftDate: true,
        startTime: true,
        endTime: true,
        maxSlots: true,
      },
      orderBy: [asc(shifts.shiftDate)],
    }),

    dbAdmin.query.tasks.findMany({
      where: and(eq(tasks.orgId, orgId), inCampYear(tasks.year, tasks.eventId, year, eventIds)),
      columns: { eventId: true, title: true, phase: true, team: true, dueDate: true, isSafetyCritical: true },
      orderBy: [asc(tasks.dueDate)],
    }),

    features.offersMeals
      ? dbAdmin.query.menuItems.findMany({
          where: and(eq(menuItems.orgId, orgId), inCampYear(menuItems.year, menuItems.eventId, year, eventIds)),
          columns: {
            eventId: true,
            date: true,
            mealType: true,
            name: true,
            description: true,
            perCapitaQuantity: true,
          },
          orderBy: [asc(menuItems.date)],
        })
      : Promise.resolve([]),
  ]);

  const {
    events: yearEvents,
    duesLines: duesRows,
    budgetLines: budgetRows,
    vendors: vendorRows,
    vendorPayments: vendorPaymentRows,
  } = ledger;
  const profileMap = new Map(memberRows.map((p) => [p.id, p]));
  const campYearMap = new Map(campYearRows.map((cy) => [cy.userId, cy]));
  const shiftTypeMap = new Map(shiftTypeRows.map((st) => [st.id, st.name]));
  const vendorNameMap = new Map(vendorRows.map((v) => [v.id, v.name]));
  const shelterIds = shelterRows.map((s) => s.id);
  const shiftIds = shiftRows.map((s) => s.id);
  const [assignmentRows, signupRows] = await Promise.all([
    shelterIds.length > 0
      ? dbAdmin.query.shelterAssignments.findMany({
          where: and(eq(shelterAssignments.orgId, orgId), inArray(shelterAssignments.shelterId, shelterIds)),
          columns: { shelterId: true, userId: true, isOwner: true, status: true },
        })
      : Promise.resolve([]),

    shiftIds.length > 0
      ? dbAdmin.query.shiftSignups.findMany({
          where: and(eq(shiftSignups.orgId, orgId), inArray(shiftSignups.shiftId, shiftIds)),
          columns: { shiftId: true, userId: true, status: true },
        })
      : Promise.resolve([]),
  ]);

  // The collected lines, by the year summary cards' revenue rule, so the two totals match.
  const totalDuesRevenue = duesRows.filter((d) => d.collected).reduce((sum, d) => sum + Number(d.total ?? 0), 0);
  const eventNameMap = new Map(yearEvents.map((event) => [event.id, event.name]));
  const eventLabel = (eventId: string | null) => (eventId ? (eventNameMap.get(eventId) ?? "Unknown event") : "Annual");
  const totalBudgeted = budgetRows.reduce((sum, b) => sum + Number(b.estimatedAmount ?? 0), 0);
  const totalSpent = budgetRows.reduce((sum, b) => sum + Number(b.actualAmount ?? 0), 0);
  const totalVendorPaid = vendorPaymentRows
    .filter((vp) => vp.status === "paid")
    .reduce((sum, vp) => sum + Number(vp.amount), 0);

  tabs.push({
    name: "Summary",
    headers: ["Metric", "Value"],
    rows: [
      ["Year", year],
      ["Total Members", memberRows.length],
      ["Attending Members", campYearRows.length],
      ["Dues Revenue", totalDuesRevenue],
      ["Budget (Estimated)", totalBudgeted],
      ["Budget (Actual)", totalSpent],
      ["Vendor Payments", totalVendorPaid],
      ["Vendors", vendorRows.length],
      ["Scholarships", scholarshipRows.length],
    ],
  });

  tabs.push({
    name: "Members",
    headers: ["Name", "Email", "Phone", "Role", "Status", "Arrival", "Departure", "Ticket Status"],
    rows: memberRows.map((m) => {
      const cy = campYearMap.get(m.id);
      return [m.name, m.email, m.phone, m.role, m.status, cy?.arrivalDate, cy?.departureDate, cy?.ticketStatus];
    }),
  });

  tabs.push({
    name: "Dues Transactions",
    headers: ["Date", "Member", "Event", "Description", "Type", "Amount", "Refunded", "Counted in Revenue"],
    rows: duesRows.map((d) => {
      const profile = d.userId ? profileMap.get(d.userId) : null;
      return [
        d.createdAt,
        profile?.name ?? "Unknown",
        eventLabel(d.eventId),
        d.description,
        d.duesType,
        d.total,
        d.refunded ? "Yes" : "",
        d.collected ? "Yes" : "No",
      ];
    }),
  });

  tabs.push({
    name: "Fee Tiers",
    headers: ["Event", "Display Name", "Slug", "Amount", "Active", "Guideline"],
    rows: feeTierRows.map((ft) => [
      eventLabel(ft.eventId),
      ft.displayName,
      ft.name,
      ft.amount,
      ft.isActive ? "Yes" : "No",
      ft.guideline,
    ]),
  });

  tabs.push({
    name: "Budget",
    headers: ["Event", "Category", "Description", "Estimated", "Actual", "Variance", "Notes"],
    rows: budgetRows.map((b) => {
      const est = Number(b.estimatedAmount ?? 0);
      const act = Number(b.actualAmount ?? 0);
      return [
        eventLabel(b.eventId),
        b.category,
        b.description,
        b.estimatedAmount,
        b.actualAmount,
        (est - act).toFixed(2),
        b.notes,
      ];
    }),
  });

  tabs.push({
    name: "Vendors",
    headers: ["Name", "Type", "Service", "Contact", "Email"],
    rows: vendorRows.map((v) => [v.name, v.vendorType, v.serviceType, v.contactName, v.contactEmail]),
  });

  tabs.push({
    name: "Vendor Payments",
    headers: ["Vendor", "Event", "Amount", "Description", "Status", "Paid Date"],
    rows: vendorPaymentRows.map((vp) => [
      vendorNameMap.get(vp.vendorId) ?? "Unknown",
      eventLabel(vp.eventId),
      vp.amount,
      vp.description,
      vp.status,
      vp.paidDate,
    ]),
  });

  tabs.push({
    name: "Scholarships",
    headers: ["Event", "Member", "Amount", "Reason", "Status", "Date"],
    rows: scholarshipRows.map((s) => {
      const profile = s.userId ? profileMap.get(s.userId) : null;
      return [eventLabel(s.eventId), profile?.name ?? "Unknown", s.discountAmount, s.reason, s.status, s.createdAt];
    }),
  });

  const confirmedAssignmentsByShelter = new Map<string, string[]>();
  for (const assignment of assignmentRows) {
    if (assignment.status !== "confirmed") continue;
    const assignedNames = confirmedAssignmentsByShelter.get(assignment.shelterId) ?? [];
    assignedNames.push(profileMap.get(assignment.userId)?.name ?? "Unknown");
    confirmedAssignmentsByShelter.set(assignment.shelterId, assignedNames);
  }

  tabs.push({
    name: "Shelters",
    headers: ["Event", "Name", "Type", "RV Length", "Amperage", "Max Occupants", "Assigned Members"],
    rows: shelterRows.map((s) => {
      const assigned = (confirmedAssignmentsByShelter.get(s.id) ?? []).join("; ");
      return [eventLabel(s.eventId), s.name, s.shelterType, s.rvLengthFt, s.rvAmperage, s.maxOccupants, assigned];
    }),
  });

  tabs.push({
    name: "Inventory",
    headers: ["Item", "Category", "On Hand", "Needed", "Location"],
    rows: inventoryRows.map((i) => [
      i.name,
      i.category,
      i.quantityOnHand,
      i.quantityNeeded,
      i.inventoryLocation?.name ?? "",
    ]),
  });

  const confirmedByShift = new Map<string, number>();
  for (const su of signupRows) {
    if (su.status !== "confirmed") continue;
    confirmedByShift.set(su.shiftId, (confirmedByShift.get(su.shiftId) ?? 0) + 1);
  }

  tabs.push({
    name: "Shifts",
    headers: ["Event", "Date", "Type", "Start", "End", "Max Signups", "Confirmed Signups"],
    rows: shiftRows.map((s) => {
      const typeName = s.shiftTypeId ? (shiftTypeMap.get(s.shiftTypeId) ?? "Unknown") : "";
      return [
        eventLabel(s.eventId),
        s.shiftDate,
        typeName,
        s.startTime,
        s.endTime,
        s.maxSlots,
        confirmedByShift.get(s.id) ?? 0,
      ];
    }),
  });

  tabs.push({
    name: "Tasks",
    headers: ["Event", "Title", "Phase", "Team", "Due Date", "Safety Critical"],
    rows: taskRows.map((t) => [
      eventLabel(t.eventId),
      t.title,
      t.phase,
      t.team,
      t.dueDate,
      t.isSafetyCritical ? "Yes" : "",
    ]),
  });

  if (features.offersMeals && menuRows.length > 0) {
    tabs.push({
      name: "Menu Planning",
      headers: ["Event", "Date", "Meal", "Item", "Description", "Per Capita Qty"],
      rows: menuRows.map((m) => [
        eventLabel(m.eventId),
        m.date,
        m.mealType,
        m.name,
        m.description,
        m.perCapitaQuantity,
      ]),
    });
  }

  return tabs;
}
