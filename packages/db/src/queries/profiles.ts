import { and, asc, desc, eq, ilike, inArray, isNull, lte, notInArray, or, type SQL, sql } from "drizzle-orm";

import { dbAdmin, dbRls } from "../client";
import { buildRlsToken } from "../rls";
import { campYears, memberCampYears, memberDuesStatus, profiles, shelterAssignments, shelters } from "../schema/schema";
import { shiftSignups, shifts } from "../schema/shifts";
import { formatAdminTeamLabel, getAdminTeamNamesByProfile } from "./admin-teams";

export type ProfileSortColumn = "name" | "email" | "role" | "status" | "createdAt";

type ProfileFilters = {
  role?: "applicant" | "member" | "admin" | "super_admin";
  status?: string;
  /** Multi-value role filter — the admin members table's "all" means admin+member. Wins over `role`. */
  roles?: string[];
  /** Multi-value status filter — "all" means active+inactive. Wins over `status`. */
  statuses?: string[];
  /** Case-insensitive substring match on name or email (admin member search). */
  search?: string;
  /** Sort column; defaults to `createdAt` (the stable newest-first order). */
  sortBy?: ProfileSortColumn;
  sortOrder?: "asc" | "desc";
  /** Restrict to members attending (`true`) / not attending (`false`) `year`. */
  attending?: boolean;
  /** Camp year the `attending` filter reads; ignored otherwise. */
  year?: number;
  /** Member-safe directory mode; q never searches email. */
  directory?: boolean;
  id?: string;
  homeCity?: string;
  shelterId?: string;
  shiftTypeId?: string;
  limit?: number;
  offset?: number;
};

/** Treat member directory input as literal text, not SQL LIKE wildcards. */
function escapeDirectoryLike(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

/** Shared WHERE for list/count so the two can never drift apart. */
function profileWhere(orgId: string, filters: ProfileFilters): SQL {
  const conditions: SQL[] = [eq(profiles.orgId, orgId)];

  if (filters.role) conditions.push(eq(profiles.role, filters.role));
  if (filters.status) conditions.push(eq(profiles.status, filters.status));
  if (filters.roles && filters.roles.length > 0) conditions.push(inArray(profiles.role, filters.roles));
  if (filters.statuses && filters.statuses.length > 0) conditions.push(inArray(profiles.status, filters.statuses));

  if (filters.directory) {
    conditions.push(inArray(profiles.role, ["member", "admin"]), eq(profiles.isTestAccount, false));
    if (filters.id) conditions.push(eq(profiles.id, filters.id));
    if (filters.homeCity) conditions.push(ilike(profiles.homeCity, `%${escapeDirectoryLike(filters.homeCity)}%`));
    if (filters.shelterId) {
      const assignedIds = dbAdmin
        .select({ userId: shelterAssignments.userId })
        .from(shelterAssignments)
        .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId)))
        .where(
          and(
            eq(shelterAssignments.orgId, orgId),
            eq(shelterAssignments.shelterId, filters.shelterId),
            eq(shelterAssignments.status, "confirmed"),
          ),
        );
      conditions.push(inArray(profiles.id, assignedIds));
    }
    if (filters.shiftTypeId && filters.year !== undefined) {
      const shiftIds = dbAdmin
        .select({ id: shifts.id })
        .from(shifts)
        .where(
          and(eq(shifts.orgId, orgId), eq(shifts.shiftTypeId, filters.shiftTypeId), eq(shifts.year, filters.year)),
        );
      const signupIds = dbAdmin
        .select({ userId: shiftSignups.userId })
        .from(shiftSignups)
        .where(
          and(
            eq(shiftSignups.orgId, orgId),
            inArray(shiftSignups.shiftId, shiftIds),
            isNull(shiftSignups.canceledAt),
            isNull(shiftSignups.waitlistedAt),
          ),
        );
      conditions.push(inArray(profiles.id, signupIds));
    }
  }

  const search = filters.search?.trim();
  if (search) {
    const like = `%${filters.directory ? escapeDirectoryLike(search) : search}%`;
    conditions.push(
      or(ilike(profiles.name, like), ilike(filters.directory ? profiles.playaName : profiles.email, like)) as SQL,
    );
  }

  // Attendance is a function of a camp-year row, not a profiles column. A
  // subquery keeps this one round trip and stays org-scoped.
  if (filters.attending !== undefined && filters.year !== undefined) {
    const attendingIds = dbAdmin
      .select({ userId: memberCampYears.userId })
      .from(memberCampYears)
      .where(
        and(
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.year, filters.year),
          eq(memberCampYears.attendanceResponse, "attending"),
        ),
      );
    conditions.push(filters.attending ? inArray(profiles.id, attendingIds) : notInArray(profiles.id, attendingIds));
  }

  return and(...conditions) as SQL;
}

/**
 * Get a profile by user ID.
 */
export async function getProfileById(id: string, orgId: string) {
  return dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, id), eq(profiles.orgId, orgId)),
  });
}

/**
 * Get a profile by its row id (`profiles.id`, the internal UUID — not the
 * Supabase user id) — RLS-enforced (PLA-326 pilot).
 *
 * The `orgId` filter is intentionally removed from the WHERE clause —
 * Postgres RLS policies on `profiles` (see migration
 * `20260513220800_rls_policies_pilot.sql`) enforce it from the injected
 * Supabase JWT claims. A cross-org lookup returns `undefined` rather than
 * leaking the row.
 */
export async function getProfileByIdRls(id: string, ctx: { supabaseUserId: string; orgId: string }) {
  const token = buildRlsToken(ctx);
  return dbRls.rls(token, (tx) =>
    tx.query.profiles.findFirst({
      where: eq(profiles.id, id),
    }),
  );
}

/**
 * Resolve the profile row id (`profiles.id`) for a Supabase auth user within a
 * given org. Returns `null` when the user has no profile in that org (e.g. a
 * pure org owner who was never provisioned a profile row).
 *
 * Used to record `api_keys.created_by_user_id`, which FKs `profiles.id` — not
 * the Supabase auth user id.
 */
export async function getProfileIdBySupabaseUser(supabaseUserId: string, orgId: string): Promise<string | null> {
  const profile = await dbAdmin.query.profiles.findFirst({
    columns: { id: true },
    where: and(eq(profiles.supabaseUserId, supabaseUserId), eq(profiles.orgId, orgId)),
  });
  return profile?.id ?? null;
}

/**
 * Resolve the member profile (`profiles.id`, role, status) for a Supabase auth
 * user within a given org. Returns `null` when the user has no profile in that
 * org.
 *
 * This is the `(orgId, supabaseUserId)` resolution the portal's
 * `requireOrgContext()` performs, exposed for the API's member-token path
 * (PLA-1193): the org comes from the validated `pk_live_*` key and the person
 * from a verified Supabase JWT `sub`. A login-session JWT carries no org claims
 * (the custom access-token hook only enriches OAuth-client tokens), so the
 * join has to happen here rather than being read off the token.
 */
export async function getMemberProfileForSupabaseUser(supabaseUserId: string, orgId: string) {
  const profile = await dbAdmin.query.profiles.findFirst({
    columns: { id: true, role: true, status: true },
    where: and(eq(profiles.supabaseUserId, supabaseUserId), eq(profiles.orgId, orgId)),
  });
  return profile ?? null;
}

/**
 * WHERE condition for "this profile row belongs to this Supabase user in this org"
 * — the profile-in-org authorization predicate shared by the tRPC context and the
 * embed member/admin auth helpers. Centralized so the three-part rule
 * (id + orgId + supabaseUserId) can't drift between the API surfaces (PLA-928).
 * Callers pick their own `columns` selection.
 */
export function profileInOrgWhere(profileId: string, orgId: string, supabaseUserId: string): SQL {
  // `and` is typed `SQL | undefined` because it can receive undefined conditions;
  // with three defined predicates it always returns an SQL expression.
  return and(eq(profiles.id, profileId), eq(profiles.orgId, orgId), eq(profiles.supabaseUserId, supabaseUserId)) as SQL;
}

/**
 * Get a profile by email address.
 */
export async function getProfileByEmail(email: string, orgId: string) {
  return dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.email, email), eq(profiles.orgId, orgId)),
  });
}

/**
 * List profiles with optional filters.
 *
 * Note: "is attending this year" is determined by row existence in member_camp_years,
 * not a column on profiles. Use member_camp_years queries for attending filters.
 */
export async function listProfiles(orgId: string, filters: ProfileFilters = {}) {
  const sortColumn = {
    name: profiles.name,
    email: profiles.email,
    role: profiles.role,
    status: profiles.status,
    createdAt: profiles.createdAt,
  }[filters.sortBy ?? "createdAt"];
  const direction = filters.sortOrder === "asc" ? asc : desc;

  // Stable order (id tiebreak) so offset/cursor pagination is deterministic.
  return dbAdmin.query.profiles.findMany({
    where: profileWhere(orgId, filters),
    orderBy: [direction(sortColumn), asc(profiles.id)],
    limit: filters.limit,
    offset: filters.offset,
  });
}

/**
 * Total rows matching the same filters as {@link listProfiles}. The offset-mode
 * list response needs a total for the members table's pager; cursor callers can
 * ignore it. Shares `profileWhere` so list and count can never disagree.
 */
export async function countProfiles(orgId: string, filters: ProfileFilters = {}): Promise<number> {
  const [row] = await dbAdmin
    .select({ count: sql<number>`count(*)::int` })
    .from(profiles)
    .where(profileWhere(orgId, filters));
  return row?.count ?? 0;
}

/** Per-member context the member list/directory needs but `profiles` does not carry. */
export interface MemberListEnrichment {
  yearsAttended: number[];
  attendanceResponse: string | null;
  shelterWizardDone: boolean | null;
  shelterAssignmentStatus: "confirmed" | "pending" | null;
}

/**
 * Batch enrichment for a page of `GET /members` rows (PLA-1312): camp-year
 * history + this year's attendance, and the current shelter assignment status.
 * One pair of queries per page rather than per row — ADR-085's chattiness note
 * applies, so the fan-out is deliberate and bounded.
 *
 * Org-scoped throughout: both the camp-year and shelter-assignment reads filter
 * on `orgId`, and the shelter lookup is restricted to the org's own year shelters
 * so an id from another tenant can never match (AGENTS multi-tenancy rule).
 */
export async function getMemberListEnrichment(
  orgId: string,
  profileIds: string[],
  year: number,
  options: { directory?: boolean } = {},
): Promise<Map<string, MemberListEnrichment>> {
  const out = new Map<string, MemberListEnrichment>();
  if (profileIds.length === 0) return out;

  for (const id of profileIds) {
    out.set(id, {
      yearsAttended: [],
      attendanceResponse: null,
      shelterWizardDone: null,
      shelterAssignmentStatus: null,
    });
  }

  const campYearRows = await dbAdmin
    .select({
      userId: memberCampYears.userId,
      year: memberCampYears.year,
      attendanceResponse: memberCampYears.attendanceResponse,
      shelterWizardDone: memberCampYears.shelterWizardDone,
    })
    .from(memberCampYears)
    .where(and(eq(memberCampYears.orgId, orgId), inArray(memberCampYears.userId, profileIds)))
    .orderBy(asc(memberCampYears.year));

  const historyYear = new Date().getUTCFullYear();
  for (const row of campYearRows) {
    const entry = out.get(row.userId);
    if (!entry) continue;
    if (!options.directory || (row.attendanceResponse === "attending" && row.year <= historyYear)) {
      entry.yearsAttended.push(row.year);
    }
    if (row.year === year) {
      entry.attendanceResponse = row.attendanceResponse ?? null;
      entry.shelterWizardDone = row.shelterWizardDone ?? null;
    }
  }

  // Directory history is confirmed attendance only, and never needs admin shelter context.
  if (options.directory) return out;

  const yearShelters = await dbAdmin
    .select({ id: shelters.id })
    .from(shelters)
    .where(and(eq(shelters.orgId, orgId), eq(shelters.year, year)));
  const shelterIds = yearShelters.map((s) => s.id);
  if (shelterIds.length === 0) return out;

  const assignments = await dbAdmin
    .select({ userId: shelterAssignments.userId, status: shelterAssignments.status })
    .from(shelterAssignments)
    .where(
      and(
        eq(shelterAssignments.orgId, orgId),
        inArray(shelterAssignments.userId, profileIds),
        inArray(shelterAssignments.shelterId, shelterIds),
      ),
    );

  for (const assignment of assignments) {
    const entry = out.get(assignment.userId);
    if (!entry || entry.shelterAssignmentStatus === "confirmed") continue;
    // "confirmed" wins over "pending" when a member has several assignments.
    entry.shelterAssignmentStatus = assignment.status === "confirmed" ? "confirmed" : "pending";
  }

  return out;
}

/**
 * Count profiles grouped by role and status. Used by the MCP `playaos://members`
 * resource to render a compact summary without pulling full profile rows
 * (PII like email, phone, etc.). The aggregation runs in Postgres.
 */
/** Directory display name — exact parity with the portal's getDirectoryDisplayName
 *  (member/directory/page.tsx). "First L." default; playa_name / both variants. */
export function directoryDisplayName(name: string | null, playaName: string | null, preference: string | null): string {
  const parts = (name || "").trim().split(/\s+/);
  const shortName = parts.length <= 1 ? parts[0] || "Unknown" : `${parts[0]} ${parts[parts.length - 1][0]}.`;
  switch (preference) {
    case "playa_name":
      return playaName?.trim() || shortName;
    case "both":
      return playaName?.trim() ? `${shortName} "${playaName.trim()}"` : shortName;
    default:
      return shortName;
  }
}

export interface DirectoryProfileRow {
  id: string;
  name: string | null;
  playaName: string | null;
  directoryNameDisplay: string | null;
  profilePhotoPath: string | null;
  homeCity: string | null;
  role: string | null;
  adminTitle: string | null;
  is747: boolean;
}

const DIRECTORY_ROLES = ["member", "admin", "super_admin"];

export interface DirectoryFilters {
  /** Case-insensitive substring match on the member's display name. */
  search?: string;
  /** Restrict to members marked "attending" for the org's active camp year. */
  attendingOnly?: boolean;
}

/** Safe-projection directory list for an org. Selects ONLY display-safe columns (no PII).
 *  Excludes test accounts; restricts to directory roles; name-ordered. Optional
 *  name search + "attending this year" filter (member_camp_years join), mirroring
 *  the portal directory (apps/portal/src/app/member/directory/page.tsx). */
export async function listDirectoryProfiles(
  orgId: string,
  filters: DirectoryFilters = {},
): Promise<DirectoryProfileRow[]> {
  const conditions: SQL[] = [
    eq(profiles.orgId, orgId),
    inArray(profiles.role, DIRECTORY_ROLES),
    eq(profiles.isTestAccount, false),
  ];

  const search = filters.search?.trim();
  if (search) {
    conditions.push(ilike(profiles.name, `%${search}%`));
  }

  const selection = {
    id: profiles.id,
    name: profiles.name,
    playaName: profiles.playaName,
    directoryNameDisplay: profiles.directoryNameDisplay,
    profilePhotoPath: profiles.profilePhotoPath,
    homeCity: profiles.homeCity,
    role: profiles.role,
    is747: sql<boolean>`coalesce((${profiles.customFields} ->> 'is747Alumni')::boolean, false)`,
  };

  const activeYear = await dbAdmin.query.campYears.findFirst({
    columns: { year: true },
    where: and(eq(campYears.orgId, orgId), eq(campYears.status, "active")),
  });
  const year = activeYear?.year ?? new Date().getFullYear();

  const rows = filters.attendingOnly
    ? // Only members with a member_camp_years row marked "attending" for the active
      // camp year — same rule the portal directory applies.
      await dbAdmin
        .select(selection)
        .from(profiles)
        .innerJoin(
          memberCampYears,
          and(
            eq(memberCampYears.userId, profiles.id),
            eq(memberCampYears.orgId, profiles.orgId),
            eq(memberCampYears.year, year),
            eq(memberCampYears.attendanceResponse, "attending"),
          ),
        )
        .where(and(...conditions))
        .orderBy(asc(profiles.name))
    : await dbAdmin
        .select(selection)
        .from(profiles)
        .where(and(...conditions))
        .orderBy(asc(profiles.name));

  const teamNames = await getAdminTeamNamesByProfile(
    orgId,
    year,
    rows.map((r) => r.id),
  );
  return rows.map((row) => ({ ...row, adminTitle: formatAdminTeamLabel(teamNames.get(row.id)) }));
}

export interface DirectoryMemberDetail extends DirectoryProfileRow {
  bio: string | null;
  /** null when the member hides socials (showSocialsInDirectory=false) or has none set. */
  socialMedia: Record<string, string> | null;
  arrivalDate: string | null;
  departureDate: string | null;
  yearsAttended: number[];
}

/** Coerce a jsonb value to a string→string map, dropping non-string and
 *  empty/whitespace-only entries. The profile socialMedia column is jsonb and the
 *  self-update schema is permissive, so the stored shape isn't guaranteed —
 *  sanitize before returning so callers get a value that matches its type. */
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function toStringMap(raw: unknown): Record<string, string> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (UNSAFE_KEYS.has(key) || typeof value !== "string") continue;
    const trimmed = value.trim();
    if (trimmed) out[key] = trimmed;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Safe-projection detail for one directory member (Slice 3): the list fields plus
 *  bio, active-year arrival/departure, camp-year history, and socials — the last
 *  gated by the member's showSocialsInDirectory. Returns null when the id is not a
 *  directory-eligible member in the org. Mirrors the portal member detail page. */
export async function getDirectoryMemberDetail(orgId: string, memberId: string): Promise<DirectoryMemberDetail | null> {
  const [member] = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      playaName: profiles.playaName,
      directoryNameDisplay: profiles.directoryNameDisplay,
      profilePhotoPath: profiles.profilePhotoPath,
      homeCity: profiles.homeCity,
      role: profiles.role,
      is747: sql<boolean>`coalesce((${profiles.customFields} ->> 'is747Alumni')::boolean, false)`,
      bio: profiles.bio,
      socialMedia: profiles.socialMedia,
      showSocialsInDirectory: profiles.showSocialsInDirectory,
    })
    .from(profiles)
    .where(
      and(
        eq(profiles.id, memberId),
        eq(profiles.orgId, orgId),
        inArray(profiles.role, DIRECTORY_ROLES),
        eq(profiles.isTestAccount, false),
      ),
    )
    .limit(1);

  if (!member) return null;

  const activeYear = await dbAdmin.query.campYears.findFirst({
    columns: { year: true },
    where: and(eq(campYears.orgId, orgId), eq(campYears.status, "active")),
  });

  // Arrival/departure are for the org's ACTIVE camp year only. With no active
  // camp year there is no meaningful "this year" to show, so leave them null
  // rather than guessing a year from the server clock.
  let campYear: { arrivalDate: string | null; departureDate: string | null } | undefined;
  if (activeYear) {
    [campYear] = await dbAdmin
      .select({ arrivalDate: memberCampYears.arrivalDate, departureDate: memberCampYears.departureDate })
      .from(memberCampYears)
      .where(
        and(
          eq(memberCampYears.userId, memberId),
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.year, activeYear.year),
        ),
      )
      .limit(1);
  }

  const yearRows = await dbAdmin
    .select({ year: memberCampYears.year })
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.userId, memberId),
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.attendanceResponse, "attending"),
        lte(memberCampYears.year, new Date().getUTCFullYear()),
      ),
    )
    .orderBy(asc(memberCampYears.year));

  const teamNames = await getAdminTeamNamesByProfile(orgId, activeYear?.year ?? new Date().getFullYear(), [memberId]);

  const showSocials = member.showSocialsInDirectory === true;
  return {
    id: member.id,
    name: member.name,
    playaName: member.playaName,
    directoryNameDisplay: member.directoryNameDisplay,
    profilePhotoPath: member.profilePhotoPath,
    homeCity: member.homeCity,
    role: member.role,
    adminTitle: formatAdminTeamLabel(teamNames.get(memberId)),
    is747: member.is747,
    bio: member.bio,
    socialMedia: showSocials ? toStringMap(member.socialMedia) : null,
    arrivalDate: campYear?.arrivalDate ?? null,
    departureDate: campYear?.departureDate ?? null,
    yearsAttended: yearRows.map((r) => r.year),
  };
}

export async function canAccessMemberDirectory(orgId: string, profileId: string): Promise<boolean> {
  const profile = await dbAdmin.query.profiles.findFirst({
    columns: { role: true },
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
  });

  if (!profile) return false;
  if (profile.role === "admin" || profile.role === "super_admin") return true;

  const activeYear = await dbAdmin.query.campYears.findFirst({
    columns: { year: true },
    where: and(eq(campYears.orgId, orgId), eq(campYears.status, "active")),
  });
  const year = activeYear?.year ?? new Date().getFullYear();

  const [duesStatus] = await dbAdmin
    .select({ hasPaidBaseDues: memberDuesStatus.hasPaidBaseDues })
    .from(memberDuesStatus)
    .where(
      and(eq(memberDuesStatus.userId, profileId), eq(memberDuesStatus.orgId, orgId), eq(memberDuesStatus.year, year)),
    )
    .limit(1);

  return duesStatus?.hasPaidBaseDues === true;
}

export async function countProfilesByRoleAndStatus(
  orgId: string,
): Promise<Array<{ role: string | null; status: string | null; count: number }>> {
  return dbAdmin
    .select({
      role: profiles.role,
      status: profiles.status,
      count: sql<number>`count(*)::int`,
    })
    .from(profiles)
    .where(eq(profiles.orgId, orgId))
    .groupBy(profiles.role, profiles.status);
}
