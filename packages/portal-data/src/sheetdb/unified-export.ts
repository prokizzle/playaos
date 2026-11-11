import { annualRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import {
  dailyHeadcount,
  memberCampYears,
  memberDuesStatus,
  menuItems,
  profiles,
  shelterAssignments,
  shelters,
  shiftSignups,
  shifts,
  shiftTypes,
} from "@playa-os/db/schema";
import { and, asc, eq, gte, lte } from "drizzle-orm";

import { isRvType, type ShelterType } from "../contracts/shelters";
import { joinList, strCell } from "./selectors";
import { readEventExportSources } from "./unified-export-event";

/**
 * Unified Google Sheets export (PLA-1187) — one-way DB → sheets.
 *
 * Ports waffles-admin's `sheets-unified-export.ts`: the same seven tabs, in the
 * same order, built with the same `strCell`/`joinList` selectors. PlayaOS is the
 * source of truth; the sheet is a read-only projection that is cleared and
 * rewritten (`sheetdb.sync`) on every run. Nothing here reads the sheet back.
 *
 * The tab names and column keys are the contract the camp's spreadsheet already
 * depends on — do not rename them without migrating the sheet first.
 *
 * The query layer and the pure transform are split so the mapping can be tested
 * without a database (`buildUnifiedExportRows`).
 */

/** Tab name → Google Sheets tab. Order is the order tabs are synced in. */
export const UNIFIED_EXPORT_TABS = {
  members: "Members",
  shifts: "Shift signups",
  shelters: "Shelters",
  power: "Power",
  headcount: "Headcount",
  dietary: "Dietary",
  menu: "Menu",
} as const;

export type SheetCellValue = string | number | boolean | null;
export type SheetCellRow = Record<string, SheetCellValue>;

export interface SheetTab {
  sheetName: string;
  rows: SheetCellRow[];
}

export interface MemberCampYearExport {
  userId: string;
  ticketStatus: string | null;
  arrivalDate: string | null;
  arrivalTime: string | null;
  departureDate: string | null;
  departureTime: string | null;
  transportMode: string | null;
  departureTransportMode: string | null;
  attendanceResponse: string | null;
  wantsBikeRental: boolean | null;
  bikeTypePreference: string | null;
  cookOrCleanPreference: string | null;
  isBuildWeek: boolean | null;
  isStrike: boolean | null;
  hasWillCallTicket: boolean | null;
  ticketConfirmationNumber: string | null;
  ticketNotes: string | null;
  vehiclePassStatus: string | null;
  /**
   * Event path only (ADR-132): the participation's own restrictions, which the event Headcount
   * tab counts. Absent on the annual path, where the profile's restrictions stand.
   */
  dietaryRestrictions?: string[] | null;
}

export interface ProfileExport {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  playaName: string | null;
  emergencyContact: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelationship: string | null;
  dietaryRestrictions: string[] | null;
  otherAllergies: string | null;
  hasEpipen: boolean | null;
  tshirtSize: string | null;
  teamInterests: string[] | null;
  shiftCapabilities: string[] | null;
}

export interface AssignmentExport {
  userId: string;
  shelterId: string;
  isOwner: boolean | null;
  status: string | null;
  shelterName: string | null;
  shelterType: string | null;
  shelterRvLengthFt: number | null;
  shelterYear: number | null;
  profileName: string | null;
}

export interface ShiftSignupExport {
  userId: string;
  status: string | null;
  shiftDate: string | null;
  shiftTypeName: string | null;
  shiftYear: number | null;
  profileName: string | null;
  profileEmail: string | null;
}

export interface DuesExport {
  // Nullable in the `member_dues_status` view type even though the SQL selects
  // `profiles.id`; the declared view columns are all nullable.
  userId: string | null;
  hasPaidBaseDues: boolean | null;
  hasPaidRvDues: boolean | null;
  totalPaid: string | null;
  ownsRvShelter: boolean | null;
  rvAmperage: number | null;
  rvType: string | null;
}

export interface HeadcountExport {
  dateValue: string | null;
  totalPresent: number | null;
  vegans: number | null;
  vegetarians: number | null;
  glutenFree: number | null;
  dairyFree: number | null;
  nutAllergies: number | null;
}

export interface MenuExport {
  date: string | null;
  mealType: string | null;
  name: string | null;
  description: string | null;
  perCapitaQuantity: string | null;
}

export interface ShelterExport {
  id: string;
  name: string | null;
  shelterType: string | null;
  rvLengthFt: number | null;
  rvAmperage: number | null;
  maxOccupants: number | null;
  assignments: { status: string | null; profileName: string | null }[];
}

export interface UnifiedExportInput {
  shiftTypeNames: string[];
  campYears: MemberCampYearExport[];
  profiles: ProfileExport[];
  assignments: AssignmentExport[];
  shiftSignups: ShiftSignupExport[];
  dues: DuesExport[];
  headcounts: HeadcountExport[];
  menu: MenuExport[];
  shelters: ShelterExport[];
}

function groupBy<T, K>(rows: T[], key: (row: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const row of rows) {
    const k = key(row);
    const bucket = map.get(k);
    if (bucket) bucket.push(row);
    else map.set(k, [row]);
  }
  return map;
}

/**
 * Pure transform: normalized rows in, the seven tabs out. Kept separate from the
 * Drizzle queries so the tab/column mapping is unit-tested without a database.
 */
export function buildUnifiedExportRows(input: UnifiedExportInput): SheetTab[] {
  const { shiftTypeNames } = input;

  const campYearMap = new Map(input.campYears.map((cy) => [cy.userId, cy]));
  const duesMap = new Map(input.dues.map((d) => [d.userId, d]));
  const assignmentsByShelter = groupBy(input.assignments, (a) => a.shelterId);

  // Shift dates per member → shift type name, so each member row carries the
  // dates they signed up for in that type's dynamic column.
  const shiftsByUser = new Map<string, Map<string, string[]>>();
  for (const s of input.shiftSignups) {
    if (!s.shiftTypeName) continue;
    let byType = shiftsByUser.get(s.userId);
    if (!byType) {
      byType = new Map();
      shiftsByUser.set(s.userId, byType);
    }
    const dates = byType.get(s.shiftTypeName) ?? [];
    if (s.shiftDate) dates.push(s.shiftDate);
    byType.set(s.shiftTypeName, dates);
  }

  const memberProfiles = input.profiles.filter((p) => campYearMap.has(p.id));

  const members: SheetCellRow[] = memberProfiles.map((p) => {
    const cy = campYearMap.get(p.id);
    const dues = duesMap.get(p.id);
    const assignment = input.assignments.find((a) => a.userId === p.id);
    const sharedWith = assignment
      ? (assignmentsByShelter.get(assignment.shelterId) ?? [])
          .filter((a) => a.userId !== p.id)
          .map((a) => a.profileName ?? "Unknown")
          .join(", ")
      : "";
    const byType = shiftsByUser.get(p.id);

    const row: SheetCellRow = {
      Name: strCell(p.name),
      Email: strCell(p.email),
      "Phone Number": strCell(p.phone),
      "Playa Name": strCell(p.playaName),
      "Dietary Restrictions": joinList(p.dietaryRestrictions),
      "Other Allergies": strCell(p.otherAllergies),
      "Has Epipen": strCell(p.hasEpipen),
      "Emergency Contact": strCell(p.emergencyContact),
      "Emergency Contact Name": strCell(p.emergencyContactName),
      "Emergency Contact Phone": strCell(p.emergencyContactPhone),
      "Emergency Relationship": strCell(p.emergencyContactRelationship),
      "T-Shirt Size": strCell(p.tshirtSize),
      "Team Interests": joinList(p.teamInterests),
      "Shift Capabilities": joinList(p.shiftCapabilities),
      "Ticket Status": strCell(cy?.ticketStatus),
      "Arrival Date": strCell(cy?.arrivalDate),
      "Arrival Time": strCell(cy?.arrivalTime),
      "Departure Date": strCell(cy?.departureDate),
      "Departure Time": strCell(cy?.departureTime),
      "Transport (arrival)": strCell(cy?.transportMode),
      "Transport (departure)": strCell(cy?.departureTransportMode),
      "Attendance Response": strCell(cy?.attendanceResponse),
      "Ticket Confirmation": strCell(cy?.ticketConfirmationNumber),
      "Ticket Notes": strCell(cy?.ticketNotes),
      "Will Call Ticket": strCell(cy?.hasWillCallTicket),
      "Vehicle Pass Status": strCell(cy?.vehiclePassStatus),
      // No "Vehicle Pass Confirmation" column: Waffles selected
      // `vehicle_pass_confirmation`, which does not exist on PlayOS
      // `member_camp_years`. Omitting it is the documented canonical-schema delta
      // (docs/plans/waffles-tenant-schema-diff.md) — add a migration before
      // restoring the column, never a guessed value.
      "Build Week": strCell(cy?.isBuildWeek),
      Strike: strCell(cy?.isStrike),
      "Cook or Clean Preference": strCell(cy?.cookOrCleanPreference),
      "Bike Type Preference": strCell(cy?.bikeTypePreference),
      "Wants Bike Rental": strCell(cy?.wantsBikeRental),
      "Shelter Lead": assignment?.isOwner ? "Yes" : "",
      "Shelter Name": strCell(assignment?.shelterName),
      "Shelter Type": strCell(assignment?.shelterType),
      "Shelter Size (ft)": assignment?.shelterRvLengthFt != null ? strCell(assignment.shelterRvLengthFt) : "",
      "Shared with": sharedWith,
      "Base Dues Paid": dues?.hasPaidBaseDues ? "Yes" : "No",
      "RV Dues Paid": dues?.hasPaidRvDues ? "Yes" : "No",
      "Total Paid": dues?.totalPaid != null ? strCell(dues.totalPaid) : "",
      "Owns RV Shelter": dues?.ownsRvShelter ? "Yes" : "No",
      "Dues RV Amperage": dues?.rvAmperage != null ? strCell(dues.rvAmperage) : "",
      "Dues RV Type": strCell(dues?.rvType),
    };

    for (const typeName of shiftTypeNames) {
      const dates = byType?.get(typeName);
      row[`Shift: ${typeName}`] = dates?.sort().join(", ") ?? "";
    }

    return row;
  });

  const shiftSignupRows: SheetCellRow[] = [...input.shiftSignups]
    .sort((a, b) => (a.profileEmail ?? "").localeCompare(b.profileEmail ?? ""))
    .map((s) => ({
      Name: strCell(s.profileName),
      Email: strCell(s.profileEmail),
      "Shift Date": strCell(s.shiftDate),
      "Shift Type": strCell(s.shiftTypeName),
      Status: strCell(s.status),
    }));

  const shelterRows: SheetCellRow[] = input.shelters.map((s) => ({
    Name: strCell(s.name),
    Type: strCell(s.shelterType),
    "RV Length (ft)": s.rvLengthFt ?? "",
    Amperage: s.rvAmperage ?? "",
    "Max Occupants": s.maxOccupants ?? "",
    Members: s.assignments
      .filter((a) => a.status === "confirmed")
      .map((a) => a.profileName ?? "Unknown")
      .join("; "),
  }));

  // PlayOS `shelters.rv_amperage` only admits 30 or 50 (check constraint), so the
  // "> 50 → 100 Amp" bucket is unreachable today. Kept for parity with Waffles so
  // the mapping does not silently change if that constraint is ever widened.
  const ampBuckets = [30, 50, 100];
  const powerRows: SheetCellRow[] = input.shelters
    .filter((s) => isRvType((s.shelterType ?? "") as ShelterType) && s.rvAmperage)
    .map((s) => {
      const amp = s.rvAmperage ?? 0;
      const bucket = ampBuckets.find((threshold) => amp <= threshold) ?? 100;
      return {
        "Shelter Name": strCell(s.name),
        "RV Length (ft)": s.rvLengthFt ?? "",
        "Amperage Required": `${bucket} Amp`,
      };
    });

  const headcountRows: SheetCellRow[] = input.headcounts.map((h) => ({
    Date: strCell(h.dateValue),
    "Total Present": h.totalPresent ?? "",
    Vegans: h.vegans ?? "",
    Vegetarians: h.vegetarians ?? "",
    "Gluten-Free": h.glutenFree ?? "",
    "Dairy-Free": h.dairyFree ?? "",
    "Nut Allergies": h.nutAllergies ?? "",
  }));

  // Year-scoped like every other tab: a dietary restriction only matters for
  // someone attending this camp year. (Waffles exported every profile here,
  // including applicants and past years — a meal-planning bug, not a mapping.)
  const dietaryRows: SheetCellRow[] = memberProfiles
    .filter((p) => (p.dietaryRestrictions?.length ?? 0) > 0)
    .map((p) => ({
      Name: strCell(p.name),
      Email: strCell(p.email),
      Dietary: joinList(p.dietaryRestrictions),
    }))
    .sort((a, b) => String(a.Name).localeCompare(String(b.Name)));

  const menuRows: SheetCellRow[] = input.menu.map((m) => ({
    Date: strCell(m.date),
    Meal: strCell(m.mealType),
    Item: strCell(m.name),
    Description: strCell(m.description),
    "Per Capita Qty": m.perCapitaQuantity ?? "",
  }));

  return [
    { sheetName: UNIFIED_EXPORT_TABS.members, rows: members },
    { sheetName: UNIFIED_EXPORT_TABS.shifts, rows: shiftSignupRows },
    { sheetName: UNIFIED_EXPORT_TABS.shelters, rows: shelterRows },
    { sheetName: UNIFIED_EXPORT_TABS.power, rows: powerRows },
    { sheetName: UNIFIED_EXPORT_TABS.headcount, rows: headcountRows },
    { sheetName: UNIFIED_EXPORT_TABS.dietary, rows: dietaryRows },
    { sheetName: UNIFIED_EXPORT_TABS.menu, rows: menuRows },
  ];
}

/** The rows that change with the export scope: everything except shift types and profiles. */
export interface ScopedExportSources {
  campYears: MemberCampYearExport[];
  assignments: AssignmentExport[];
  shiftSignups: ShiftSignupExport[];
  dues: DuesExport[];
  headcounts: HeadcountExport[];
  menu: MenuExport[];
  shelters: Omit<ShelterExport, "assignments">[];
}

/**
 * Read the org's camp data and build the seven tabs. With `eventId` the scoped tabs read that
 * event's rows (ADR-132), otherwise the camp year's. Every query is scoped to `orgId`, including
 * the join conditions — never rely on `orgId` alone in the `where` once a join can cross tenants.
 */
export async function buildUnifiedExportTabs(orgId: string, year: number, eventId?: string): Promise<SheetTab[]> {
  const [shiftTypeRows, profileRows, sources] = await Promise.all([
    dbAdmin
      .select({ name: shiftTypes.name })
      .from(shiftTypes)
      .where(eq(shiftTypes.orgId, orgId))
      .orderBy(asc(shiftTypes.name)),
    readExportProfiles(orgId),
    eventId ? readEventExportSources(orgId, eventId) : readAnnualExportSources(orgId, year),
  ]);

  const assignmentsByShelter = groupBy(sources.assignments, (a) => a.shelterId);

  return buildUnifiedExportRows({
    shiftTypeNames: shiftTypeRows.map((r) => r.name),
    profiles: eventId ? withParticipationDietary(profileRows, sources.campYears) : profileRows,
    ...sources,
    shelters: sources.shelters.map((s) => ({
      ...s,
      assignments: (assignmentsByShelter.get(s.id) ?? []).map((a) => ({
        status: a.status,
        profileName: a.profileName,
      })),
    })),
  });
}

/**
 * On the event path a participant's restrictions are their participation's, the same values the
 * event Headcount tab counts, so the Members and Dietary tabs agree with it. A participant with no
 * restrictions on the event exports none, even when their profile lists some.
 */
export function withParticipationDietary(
  profiles: ProfileExport[],
  campYears: MemberCampYearExport[],
): ProfileExport[] {
  const byProfile = new Map(campYears.map((cy) => [cy.userId, cy.dietaryRestrictions ?? null]));
  return profiles.map((p) => (byProfile.has(p.id) ? { ...p, dietaryRestrictions: byProfile.get(p.id) ?? null } : p));
}

/** The camp year's annual rows: `year` with no event (the annual path, playa-0i3qp.11.100). */
async function readAnnualExportSources(orgId: string, year: number): Promise<ScopedExportSources> {
  const [campYearRows, assignmentRows, signupRows, duesRows, headcountRows, menuRows, shelterRows] = await Promise.all([
    dbAdmin
      .select({
        userId: memberCampYears.userId,
        ticketStatus: memberCampYears.ticketStatus,
        arrivalDate: memberCampYears.arrivalDate,
        arrivalTime: memberCampYears.arrivalTime,
        departureDate: memberCampYears.departureDate,
        departureTime: memberCampYears.departureTime,
        transportMode: memberCampYears.transportMode,
        departureTransportMode: memberCampYears.departureTransportMode,
        attendanceResponse: memberCampYears.attendanceResponse,
        wantsBikeRental: memberCampYears.wantsBikeRental,
        bikeTypePreference: memberCampYears.bikeTypePreference,
        cookOrCleanPreference: memberCampYears.cookOrCleanPreference,
        isBuildWeek: memberCampYears.isBuildWeek,
        isStrike: memberCampYears.isStrike,
        hasWillCallTicket: memberCampYears.hasWillCallTicket,
        ticketConfirmationNumber: memberCampYears.ticketConfirmationNumber,
        ticketNotes: memberCampYears.ticketNotes,
        vehiclePassStatus: memberCampYears.vehiclePassStatus,
      })
      .from(memberCampYears)
      .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year))),

    dbAdmin
      .select({
        userId: shelterAssignments.userId,
        shelterId: shelterAssignments.shelterId,
        isOwner: shelterAssignments.isOwner,
        status: shelterAssignments.status,
        shelterName: shelters.name,
        shelterType: shelters.shelterType,
        shelterRvLengthFt: shelters.rvLengthFt,
        shelterYear: shelters.year,
        profileName: profiles.name,
      })
      .from(shelterAssignments)
      .innerJoin(
        shelters,
        and(eq(shelterAssignments.shelterId, shelters.id), eq(shelterAssignments.orgId, shelters.orgId)),
      )
      .innerJoin(
        profiles,
        and(eq(shelterAssignments.userId, profiles.id), eq(shelterAssignments.orgId, profiles.orgId)),
      )
      .where(
        and(
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.status, "confirmed"),
          annualRows(shelters, year),
        ),
      ),

    dbAdmin
      .select({
        userId: shiftSignups.userId,
        status: shiftSignups.status,
        shiftDate: shifts.shiftDate,
        shiftTypeName: shiftTypes.name,
        shiftYear: shifts.year,
        profileName: profiles.name,
        profileEmail: profiles.email,
      })
      .from(shiftSignups)
      .innerJoin(shifts, and(eq(shiftSignups.shiftId, shifts.id), eq(shiftSignups.orgId, shifts.orgId)))
      .innerJoin(shiftTypes, and(eq(shifts.shiftTypeId, shiftTypes.id), eq(shifts.orgId, shiftTypes.orgId)))
      .innerJoin(profiles, and(eq(shiftSignups.userId, profiles.id), eq(shiftSignups.orgId, profiles.orgId)))
      .where(and(eq(shiftSignups.orgId, orgId), eq(shiftSignups.status, "confirmed"), annualRows(shifts, year))),

    dbAdmin
      .select({
        userId: memberDuesStatus.userId,
        hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues,
        hasPaidRvDues: memberDuesStatus.hasPaidRvDues,
        totalPaid: memberDuesStatus.totalPaid,
        ownsRvShelter: memberDuesStatus.ownsRvShelter,
        rvAmperage: memberDuesStatus.rvAmperage,
        rvType: memberDuesStatus.rvType,
      })
      .from(memberDuesStatus)
      .where(and(eq(memberDuesStatus.orgId, orgId), eq(memberDuesStatus.year, year))),

    dbAdmin
      .select({
        dateValue: dailyHeadcount.dateValue,
        totalPresent: dailyHeadcount.totalPresent,
        vegans: dailyHeadcount.vegans,
        vegetarians: dailyHeadcount.vegetarians,
        glutenFree: dailyHeadcount.glutenFree,
        dairyFree: dailyHeadcount.dairyFree,
        nutAllergies: dailyHeadcount.nutAllergies,
      })
      .from(dailyHeadcount)
      .where(
        and(
          eq(dailyHeadcount.orgId, orgId),
          gte(dailyHeadcount.dateValue, `${year}-01-01`),
          lte(dailyHeadcount.dateValue, `${year}-12-31`),
        ),
      )
      .orderBy(asc(dailyHeadcount.dateValue)),

    dbAdmin
      .select({
        date: menuItems.date,
        mealType: menuItems.mealType,
        name: menuItems.name,
        description: menuItems.description,
        perCapitaQuantity: menuItems.perCapitaQuantity,
      })
      .from(menuItems)
      .where(and(eq(menuItems.orgId, orgId), annualRows(menuItems, year)))
      .orderBy(asc(menuItems.date), asc(menuItems.mealType)),

    dbAdmin
      .select({
        id: shelters.id,
        name: shelters.name,
        shelterType: shelters.shelterType,
        rvLengthFt: shelters.rvLengthFt,
        rvAmperage: shelters.rvAmperage,
        maxOccupants: shelters.maxOccupants,
      })
      .from(shelters)
      .where(and(eq(shelters.orgId, orgId), annualRows(shelters, year)))
      .orderBy(asc(shelters.shelterType), asc(shelters.name)),
  ]);

  return {
    campYears: campYearRows,
    assignments: assignmentRows,
    shiftSignups: signupRows,
    dues: duesRows,
    headcounts: headcountRows,
    menu: menuRows,
    shelters: shelterRows,
  };
}

function readExportProfiles(orgId: string) {
  return dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      phone: profiles.phone,
      playaName: profiles.playaName,
      emergencyContact: profiles.emergencyContact,
      emergencyContactName: profiles.emergencyContactName,
      emergencyContactPhone: profiles.emergencyContactPhone,
      emergencyContactRelationship: profiles.emergencyContactRelationship,
      dietaryRestrictions: profiles.dietaryRestrictions,
      otherAllergies: profiles.otherAllergies,
      hasEpipen: profiles.hasEpipen,
      tshirtSize: profiles.tshirtSize,
      teamInterests: profiles.teamInterests,
      shiftCapabilities: profiles.shiftCapabilities,
    })
    .from(profiles)
    .where(eq(profiles.orgId, orgId))
    .orderBy(asc(profiles.name));
}
