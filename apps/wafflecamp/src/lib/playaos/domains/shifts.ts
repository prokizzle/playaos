import type {
  AdminShift,
  AdminShiftType,
  MemberShiftView,
  MemberTagAssignment,
  PlayaOSClient,
  ShiftAdminOperation,
  ShiftAdminOperationResult,
  ShiftAdminWorkflow,
  ShiftAdminWorkflowResult,
} from "@playaos/api-client";

import { ActionError } from "@/lib/errors/errors";
import { createClient } from "@/lib/supabase/server";

import type { EventSelectionScope } from "../event-selection";
import { type PlayaosBackend, resolveBackend } from "../flag";
import type { ImportantDate, ImportantDatesDomain } from "./important-dates";
import { scopeShiftOperation } from "./shift-event-scope";
import { buildShiftPlannerReads } from "./shifts-planner";

export interface AdminShiftRow {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  max_slots: number;
  notes?: string;
  is_published?: boolean;
  shift_type_name: string;
  signups: Array<{
    id: string;
    user_id?: string;
    member_name: string;
    status: string;
    role?: string;
    force_assigned?: boolean;
    dietary_restrictions?: string[] | null;
  }>;
}

export interface AdminShiftTypeRow {
  id: string;
  name: string;
  description: string | null;
  duration_hours: number;
}

export interface AdminShiftsPageData {
  eventStartDate: string | null;
  eventEndDate: string | null;
  shiftTypes: AdminShiftTypeRow[];
  shifts: AdminShiftRow[];
  memberTagsMap: Record<string, { name: string; color: string }[]>;
}

/** The member's schedule. The legacy backend has no resolved event, so the scope fields are not part of it. */
export type MemberSchedule = Pick<MemberShiftView, "arrivalDate" | "departureDate" | "shifts">;

export interface ShiftsDomain {
  /** With a selected event, that event's schedule (ADR-132); without, the API's configured camp year. */
  getMemberSchedule(scope?: EventSelectionScope): Promise<MemberSchedule>;
  mobile: PlayaOSClient["shifts"]["mobile"];
  memberAction: PlayaOSClient["shifts"]["memberAction"];
  getMemberView: typeof import("./shifts-legacy-member").getLegacyMemberShiftView;
  getAvailableMembersForShift: typeof import("./shifts-legacy-planner").getAvailableMembersForShift;
  getAvailableSheltersForShift: typeof import("./shifts-legacy-planner").getAvailableSheltersForShift;
  /** `year` is the admin page's year. Without it the API resolves its configured camp year (ADR-132). */
  getUnassignedMembers(year?: number): ReturnType<typeof import("./shifts-legacy-planner").getUnassignedMembers>;
  getShelterMatesForShift: typeof import("./shifts-legacy-planner").getShelterMatesForShift;
  /** `year` is the admin page's year. Without it the API resolves its configured camp year (ADR-132). */
  fetchRosterWithQuotas(year?: number): ReturnType<typeof import("./shifts-legacy-planner").fetchRosterWithQuotas>;

  adminWorkflow(input: ShiftAdminWorkflow): Promise<ShiftAdminWorkflowResult>;
  adminOperation(input: ShiftAdminOperation): Promise<ShiftAdminOperationResult>;
  getAdminPageData(year: number): Promise<AdminShiftsPageData>;
}

const PAGE_LIMIT = 100;
const MAX_PAGES = 20;

function fromApiType(row: AdminShiftType): AdminShiftTypeRow {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    duration_hours: row.durationHours === null ? 2 : Number(row.durationHours),
  };
}

function fromApiShift(row: AdminShift): AdminShiftRow {
  return {
    id: row.id,
    shift_date: row.shiftDate,
    start_time: row.startTime ?? "09:00",
    end_time: row.endTime ?? "11:00",
    max_slots: row.maxSlots ?? 2,
    notes: row.notes ?? undefined,
    is_published: row.isPublished ?? false,
    shift_type_name: row.shiftType?.name ?? "Unknown",
    signups: row.shiftSignups.map((signup) => ({
      id: signup.id,
      user_id: signup.userId,
      member_name: signup.member?.name ?? "Unknown",
      status: signup.status ?? "signed_up",
      role: signup.role ?? "volunteer",
      force_assigned: signup.forceAssigned ?? false,
      dietary_restrictions: signup.member?.dietaryRestrictions ?? null,
    })),
  };
}

function tagsMap(assignments: MemberTagAssignment[]): AdminShiftsPageData["memberTagsMap"] {
  const result: AdminShiftsPageData["memberTagsMap"] = {};
  for (const assignment of assignments) {
    const tag = assignment.tag;
    if (!tag) continue;
    const memberTags = result[assignment.memberId] ?? [];
    memberTags.push({ name: tag.name, color: tag.color ?? "neutral" });
    result[assignment.memberId] = memberTags;
  }
  return result;
}

function eventRange(dates: ImportantDate[]) {
  const events = dates
    .filter((date) => date.category === "event")
    .sort((left, right) => left.date.localeCompare(right.date));
  return { eventStartDate: events[0]?.date ?? null, eventEndDate: events.at(-1)?.date ?? null };
}

/** A member's view: the selected event when one is passed, else no scope and the API's configured camp year (ADR-132). */
function scopedMemberView(client: PlayaOSClient, scope?: EventSelectionScope): Promise<MemberShiftView> {
  return scope ? client.shifts.memberView(scope) : client.shifts.memberView();
}

/** The year alone: the API resolves which event (or the annual path) it means (ADR-132). */
async function adminShiftRows(client: PlayaOSClient, year: number): Promise<AdminShift[]> {
  const rows: AdminShift[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await client.shifts.adminList({ year, limit: PAGE_LIMIT, cursor });
    rows.push(...result.data);
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return rows;
}

function playaosShifts(getClient: () => PlayaOSClient, importantDates: ImportantDatesDomain): ShiftsDomain {
  return {
    ...buildShiftPlannerReads(getClient),
    getMemberSchedule: (scope) => scopedMemberView(getClient(), scope),
    // A caller's scope passes through; without one the API resolves its configured camp year (ADR-132).
    mobile: (params, opts) => getClient().shifts.mobile(params, opts),
    memberAction: (input, opts) => getClient().shifts.memberAction(input, opts),
    async getMemberView() {
      const data = await scopedMemberView(getClient());
      return {
        ...data,
        shifts: data.shifts.map((row) => ({
          signup_id: row.signupId,
          shift_id: row.shiftId,
          shift_type_name: row.shiftTypeName,
          shift_date: row.shiftDate,
          start_time: row.startTime ?? "",
          end_time: row.endTime ?? "",
          status: row.status ?? "signed_up",
          coworkers: row.coworkers,
        })),
      };
    },
    adminOperation: (input) => getClient().shifts.adminOperation(scopeShiftOperation(input)),
    // publish carries the page's year (or nothing); the API resolves the event (ADR-132).
    adminWorkflow: (input) => getClient().shifts.adminWorkflow(input),
    async getAdminPageData(year) {
      const client = getClient();
      const [types, dates, assignments, rows] = await Promise.all([
        client.shifts.adminTypes(),
        importantDates.list({ year }),
        client.tags.assignments(),
        adminShiftRows(client, year),
      ]);
      return {
        ...eventRange(dates),
        shiftTypes: types.map(fromApiType),
        shifts: rows.map(fromApiShift),
        memberTagsMap: tagsMap(assignments),
      };
    },
  };
}

interface LegacyShiftSignup {
  id: string;
  user_id: string;
  status: string | null;
  role: string | null;
  force_assigned: boolean | null;
  profile: { name: string | null; dietary_restrictions: string[] | null } | null;
}

/**
 * The year a legacy planner read uses: the caller's bound year, else the configured camp year.
 * Never the clock (ADR-132); with neither, the read fails rather than guess.
 */
async function legacyBoundYear(importantDates: ImportantDatesDomain, year: number | undefined): Promise<number> {
  if (year !== undefined) return year;
  const configured = await importantDates.getConfiguredActiveYear();
  if (configured === null) throw new ActionError("No active camp year is configured", "VALIDATION");
  return configured;
}

function legacyShifts(importantDates: ImportantDatesDomain): ShiftsDomain {
  return {
    async getMemberSchedule(scope) {
      // The legacy tables have no events; only the PlayaOS backend reads a selected event.
      if (scope) throw new Error("Event-scoped shift schedules require the PlayaOS backend");
      const { getLegacyMemberShiftView } = await import("./shifts-legacy-member");
      const data = await getLegacyMemberShiftView();
      return {
        arrivalDate: data.arrivalDate,
        departureDate: data.departureDate,
        shifts: data.shifts.map((shift) => ({
          signupId: shift.signup_id,
          shiftId: shift.shift_id,
          shiftTypeName: shift.shift_type_name,
          shiftDate: shift.shift_date,
          startTime: shift.start_time,
          endTime: shift.end_time,
          status: shift.status,
          coworkers: shift.coworkers,
        })),
      };
    },
    async mobile() {
      throw new Error("Legacy mobile shifts use the authenticated mobile route");
    },
    async memberAction() {
      throw new Error("Legacy mobile shifts use the authenticated mobile route");
    },
    async getMemberView() {
      return (await import("./shifts-legacy-member")).getLegacyMemberShiftView();
    },
    async getAvailableMembersForShift(shiftDate: string) {
      const legacy = await import("./shifts-legacy-planner");
      return legacy.getAvailableMembersForShift(shiftDate);
    },
    async getAvailableSheltersForShift(shiftDate: string) {
      const legacy = await import("./shifts-legacy-planner");
      return legacy.getAvailableSheltersForShift(shiftDate);
    },
    async getUnassignedMembers(year?: number) {
      const legacy = await import("./shifts-legacy-planner");
      return legacy.getUnassignedMembers(await legacyBoundYear(importantDates, year));
    },
    async getShelterMatesForShift(shiftId: string) {
      const legacy = await import("./shifts-legacy-planner");
      return legacy.getShelterMatesForShift(shiftId);
    },
    async fetchRosterWithQuotas(year?: number) {
      const legacy = await import("./shifts-legacy-planner");
      return legacy.fetchRosterWithQuotas(await legacyBoundYear(importantDates, year));
    },
    async adminWorkflow(input) {
      const { runLegacyShiftWorkflow } = await import("./shifts-legacy-operation");
      return runLegacyShiftWorkflow(input);
    },
    async adminOperation(input) {
      const { runLegacyShiftOperation } = await import("./shifts-legacy-operation");
      return runLegacyShiftOperation(input);
    },
    async getAdminPageData(year) {
      const supabase = await createClient();
      const [dates, typesResult, shiftsResult, assignmentsResult] = await Promise.all([
        importantDates.list({ year }),
        supabase.from("shift_types").select("id, name, description, duration_hours").order("name"),
        supabase
          .from("shifts")
          .select(`id, shift_date, start_time, end_time, max_slots, notes, is_published,
            shift_type:shift_types(name), shift_signups!shift_signups_shift_id_fkey(id, user_id, status, role, force_assigned,
              profile:profiles!shift_signups_user_id_fkey(name, dietary_restrictions))`)
          .eq("year", year)
          .order("shift_date", { ascending: true }),
        supabase.from("member_tag_assignments").select("user_id, tag:member_tags(name, color)"),
      ]);

      const typeRows = typesResult.data ?? [];
      const shiftRows = shiftsResult.data ?? [];
      const assignmentRows = assignmentsResult.data ?? [];
      const memberTagsMap: AdminShiftsPageData["memberTagsMap"] = {};
      for (const assignment of assignmentRows) {
        const tag = assignment.tag as { name: string; color: string | null } | null;
        if (!tag) continue;
        const memberTags = memberTagsMap[assignment.user_id] ?? [];
        memberTags.push({ name: tag.name, color: tag.color ?? "neutral" });
        memberTagsMap[assignment.user_id] = memberTags;
      }

      return {
        ...eventRange(dates),
        shiftTypes: typeRows.map((type) => ({ ...type, duration_hours: type.duration_hours ?? 2 })),
        shifts: shiftRows.map((shift) => ({
          id: shift.id,
          shift_date: shift.shift_date,
          start_time: shift.start_time ?? "09:00",
          end_time: shift.end_time ?? "11:00",
          max_slots: shift.max_slots ?? 2,
          notes: shift.notes ?? undefined,
          is_published: shift.is_published ?? false,
          shift_type_name: (shift.shift_type as { name: string } | null)?.name ?? "Unknown",
          signups: ((shift.shift_signups ?? []) as unknown as LegacyShiftSignup[]).map((signup) => ({
            id: signup.id,
            user_id: signup.user_id,
            member_name: signup.profile?.name ?? "Unknown",
            status: signup.status ?? "signed_up",
            role: signup.role ?? "volunteer",
            force_assigned: signup.force_assigned ?? false,
            dietary_restrictions: signup.profile?.dietary_restrictions ?? null,
          })),
        })),
        memberTagsMap,
      };
    },
  };
}

export function buildShiftsDomain(
  getClient: () => PlayaOSClient,
  importantDates: ImportantDatesDomain,
  backend: PlayaosBackend = resolveBackend("shifts"),
): ShiftsDomain {
  return backend === "playaos" ? playaosShifts(getClient, importantDates) : legacyShifts(importantDates);
}
