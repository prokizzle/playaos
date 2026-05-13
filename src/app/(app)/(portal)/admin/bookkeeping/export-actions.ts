"use server";

import { and, asc, eq } from "drizzle-orm";

import { getCampFeatures } from "@/config/camp";
import { db } from "@/lib/drizzle";
import {
  budgetItems,
  duesPayments,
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
  vendorPayments,
  vendors,
} from "@/lib/drizzle/schema/schema";

export interface ExportTab {
  name: string;
  headers: string[];
  rows: (string | number | boolean | null | undefined)[][];
}

/**
 * Aggregate all year data for export across admin domains.
 * Returns an array of tabs, each with headers and rows.
 * Feature-gated tabs are only included when the feature is enabled.
 */
export async function getYearExportData(orgId: string, year: number): Promise<ExportTab[]> {
  const features = getCampFeatures();
  const tabs: ExportTab[] = [];

  // Fetch all data in parallel
  const [
    memberRows,
    campYearRows,
    duesRows,
    feeTierRows,
    budgetRows,
    vendorRows,
    vendorPaymentRows,
    scholarshipRows,
    shelterRows,
    assignmentRows,
    inventoryRows,
    shiftTypeRows,
    shiftRows,
    signupRows,
    taskRows,
    menuRows,
  ] = await Promise.all([
    // Members
    db.query.profiles.findMany({
      where: eq(profiles.orgId, orgId),
      columns: { id: true, name: true, email: true, phone: true, role: true, status: true },
      orderBy: [asc(profiles.name)],
    }),

    // Camp year attendance
    db.query.memberCampYears.findMany({
      where: and(eq(memberCampYears.year, year), eq(memberCampYears.orgId, orgId)),
      columns: { userId: true, arrivalDate: true, departureDate: true, ticketStatus: true },
    }),

    // Dues
    db.query.duesPayments.findMany({
      where: and(eq(duesPayments.year, year), eq(duesPayments.orgId, orgId)),
      columns: {
        id: true,
        userId: true,
        description: true,
        duesType: true,
        total: true,
        createdAt: true,
        refunded: true,
      },
      orderBy: [asc(duesPayments.createdAt)],
    }),

    // Fee tiers
    db.query.feeTiers.findMany({
      where: and(eq(feeTiers.year, year), eq(feeTiers.orgId, orgId)),
      columns: { displayName: true, name: true, amount: true, isActive: true, guideline: true },
      orderBy: [asc(feeTiers.displayName)],
    }),

    // Budget
    db.query.budgetItems.findMany({
      where: and(eq(budgetItems.year, year), eq(budgetItems.orgId, orgId)),
      columns: { category: true, description: true, estimatedAmount: true, actualAmount: true, notes: true },
    }),

    // Vendors
    db.query.vendors.findMany({
      where: and(eq(vendors.year, year), eq(vendors.orgId, orgId)),
      columns: { id: true, name: true, serviceType: true, contactName: true, contactEmail: true, vendorType: true },
      orderBy: [asc(vendors.name)],
    }),

    // Vendor payments
    db
      .select({
        vendorId: vendorPayments.vendorId,
        amount: vendorPayments.amount,
        description: vendorPayments.description,
        status: vendorPayments.status,
        paidDate: vendorPayments.paidDate,
      })
      .from(vendorPayments)
      .innerJoin(vendors, eq(vendorPayments.vendorId, vendors.id))
      .where(and(eq(vendors.year, year), eq(vendorPayments.orgId, orgId))),

    // Scholarships
    db.query.scholarships.findMany({
      where: and(eq(scholarships.year, year), eq(scholarships.orgId, orgId)),
      columns: { userId: true, discountAmount: true, reason: true, status: true, createdAt: true },
    }),

    // Shelters
    db.query.shelters.findMany({
      where: and(eq(shelters.year, year), eq(shelters.orgId, orgId)),
      columns: { id: true, name: true, shelterType: true, rvLengthFt: true, rvAmperage: true, maxOccupants: true },
      orderBy: [asc(shelters.name)],
    }),

    // Shelter assignments
    db.query.shelterAssignments.findMany({
      where: eq(shelterAssignments.orgId, orgId),
      columns: { shelterId: true, userId: true, isOwner: true, status: true },
    }),

    // Inventory
    db.query.inventoryItems.findMany({
      where: and(eq(inventoryItems.year, year), eq(inventoryItems.orgId, orgId)),
      columns: { name: true, category: true, quantityOnHand: true, quantityNeeded: true },
      with: { inventoryLocation: { columns: { name: true } } },
      orderBy: [asc(inventoryItems.name)],
    }),

    // Shift types
    db.query.shiftTypes.findMany({
      where: eq(shiftTypes.orgId, orgId),
      columns: { id: true, name: true },
    }),

    // Shifts
    db.query.shifts.findMany({
      where: and(eq(shifts.year, year), eq(shifts.orgId, orgId)),
      columns: { id: true, shiftTypeId: true, shiftDate: true, startTime: true, endTime: true, maxSlots: true },
      orderBy: [asc(shifts.shiftDate)],
    }),

    // Shift signups
    db.query.shiftSignups.findMany({
      where: eq(shiftSignups.orgId, orgId),
      columns: { shiftId: true, userId: true, status: true },
    }),

    // Tasks
    db.query.tasks.findMany({
      where: and(eq(tasks.year, year), eq(tasks.orgId, orgId)),
      columns: { title: true, phase: true, team: true, dueDate: true, isSafetyCritical: true },
      orderBy: [asc(tasks.dueDate)],
    }),

    // Menu items (kitchen)
    features.offersMeals
      ? db.query.menuItems.findMany({
          where: and(eq(menuItems.year, year), eq(menuItems.orgId, orgId)),
          columns: { date: true, mealType: true, name: true, description: true, perCapitaQuantity: true },
          orderBy: [asc(menuItems.date)],
        })
      : Promise.resolve([]),
  ]);

  // Build lookup maps
  const profileMap = new Map(memberRows.map((p) => [p.id, p]));
  const campYearMap = new Map(campYearRows.map((cy) => [cy.userId, cy]));
  const shiftTypeMap = new Map(shiftTypeRows.map((st) => [st.id, st.name]));
  const vendorNameMap = new Map(vendorRows.map((v) => [v.id, v.name]));

  // Summary tab
  const totalDuesRevenue = duesRows.filter((d) => !d.refunded).reduce((sum, d) => sum + Number(d.total ?? 0), 0);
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

  // Members tab
  tabs.push({
    name: "Members",
    headers: ["Name", "Email", "Phone", "Role", "Status", "Arrival", "Departure", "Ticket Status"],
    rows: memberRows.map((m) => {
      const cy = campYearMap.get(m.id);
      return [m.name, m.email, m.phone, m.role, m.status, cy?.arrivalDate, cy?.departureDate, cy?.ticketStatus];
    }),
  });

  // Dues Transactions tab
  tabs.push({
    name: "Dues Transactions",
    headers: ["Date", "Member", "Description", "Type", "Amount", "Refunded"],
    rows: duesRows.map((d) => {
      const profile = d.userId ? profileMap.get(d.userId) : null;
      return [d.createdAt, profile?.name ?? "Unknown", d.description, d.duesType, d.total, d.refunded ? "Yes" : ""];
    }),
  });

  // Fee Tiers tab
  tabs.push({
    name: "Fee Tiers",
    headers: ["Display Name", "Slug", "Amount", "Active", "Guideline"],
    rows: feeTierRows.map((ft) => [ft.displayName, ft.name, ft.amount, ft.isActive ? "Yes" : "No", ft.guideline]),
  });

  // Budget tab
  tabs.push({
    name: "Budget",
    headers: ["Category", "Description", "Estimated", "Actual", "Variance", "Notes"],
    rows: budgetRows.map((b) => {
      const est = Number(b.estimatedAmount ?? 0);
      const act = Number(b.actualAmount ?? 0);
      return [b.category, b.description, b.estimatedAmount, b.actualAmount, (est - act).toFixed(2), b.notes];
    }),
  });

  // Vendors tab
  tabs.push({
    name: "Vendors",
    headers: ["Name", "Type", "Service", "Contact", "Email"],
    rows: vendorRows.map((v) => [v.name, v.vendorType, v.serviceType, v.contactName, v.contactEmail]),
  });

  // Vendor Payments tab
  tabs.push({
    name: "Vendor Payments",
    headers: ["Vendor", "Amount", "Description", "Status", "Paid Date"],
    rows: vendorPaymentRows.map((vp) => [
      vendorNameMap.get(vp.vendorId) ?? "Unknown",
      vp.amount,
      vp.description,
      vp.status,
      vp.paidDate,
    ]),
  });

  // Scholarships tab
  tabs.push({
    name: "Scholarships",
    headers: ["Member", "Amount", "Reason", "Status", "Date"],
    rows: scholarshipRows.map((s) => {
      const profile = s.userId ? profileMap.get(s.userId) : null;
      return [profile?.name ?? "Unknown", s.discountAmount, s.reason, s.status, s.createdAt];
    }),
  });

  // Shelters tab
  tabs.push({
    name: "Shelters",
    headers: ["Name", "Type", "RV Length", "Amperage", "Max Occupants", "Assigned Members"],
    rows: shelterRows.map((s) => {
      const assigned = assignmentRows
        .filter((a) => a.shelterId === s.id && a.status === "confirmed")
        .map((a) => profileMap.get(a.userId)?.name ?? "Unknown")
        .join("; ");
      return [s.name, s.shelterType, s.rvLengthFt, s.rvAmperage, s.maxOccupants, assigned];
    }),
  });

  // Inventory tab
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

  // Shifts tab — precompute confirmed counts to avoid O(shifts*signups)
  const confirmedByShift = new Map<string, number>();
  for (const su of signupRows) {
    if (su.status !== "confirmed") continue;
    confirmedByShift.set(su.shiftId, (confirmedByShift.get(su.shiftId) ?? 0) + 1);
  }

  tabs.push({
    name: "Shifts",
    headers: ["Date", "Type", "Start", "End", "Max Signups", "Confirmed Signups"],
    rows: shiftRows.map((s) => {
      const typeName = s.shiftTypeId ? (shiftTypeMap.get(s.shiftTypeId) ?? "Unknown") : "";
      return [s.shiftDate, typeName, s.startTime, s.endTime, s.maxSlots, confirmedByShift.get(s.id) ?? 0];
    }),
  });

  // Tasks tab
  tabs.push({
    name: "Tasks",
    headers: ["Title", "Phase", "Team", "Due Date", "Safety Critical"],
    rows: taskRows.map((t) => [t.title, t.phase, t.team, t.dueDate, t.isSafetyCritical ? "Yes" : ""]),
  });

  // Kitchen tabs (feature-gated)
  if (features.offersMeals && menuRows.length > 0) {
    tabs.push({
      name: "Menu Planning",
      headers: ["Date", "Meal", "Item", "Description", "Per Capita Qty"],
      rows: menuRows.map((m) => [m.date, m.mealType, m.name, m.description, m.perCapitaQuantity]),
    });
  }

  return tabs;
}
