import { and, asc, desc, eq, exists, ilike, inArray, isNull, lte, notInArray, or, type SQL, sql } from "drizzle-orm";

import { dbAdmin, dbRls } from "../client";
import { buildRlsToken } from "../rls";
import { campParticipationDetails, MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "../schema/event-participation";
import { eventParticipations, memberCampYears, profiles, shelterAssignments, shelters } from "../schema/schema";
import { shiftSignups, shifts } from "../schema/shifts";
import { type AdminTeamScope, formatAdminTeamLabel, getAdminTeamNamesByProfile } from "./admin-teams";
import { escapeLikePattern, memberNameSearch } from "./member-name-search";

export type ProfileSortColumn = "name" | "email" | "role" | "status" | "createdAt";

type ProfileFilters = {
  role?: "applicant" | "member" | "admin" | "super_admin";
  status?: string;
  /** Multi-value role filter — the admin members table's "all" means admin+member. Wins over `role`. */
  roles?: string[];
  /** Multi-value status filter — "all" means active+inactive. Wins over `status`. */
  statuses?: string[];
  /** Normalized literal/fuzzy name search or literal email substring (admin member search). */
  search?: string;
  /** Sort column; defaults to `createdAt` (the stable newest-first order). */
  sortBy?: ProfileSortColumn;
  sortOrder?: "asc" | "desc";
  /** Restrict to members attending (`true`) / not attending (`false`) `year`. */
  attending?: boolean;
  /** Camp year the `attending` filter reads; ignored otherwise. */
  year?: number;
  /**
   * Canonical event (`events.id`) the list is scoped to. When set, `attending`
   * reads that event's participation instead of `year`. The list always requires a
   * visible (not declined or cancelled) participation row for the event; within it,
   * `true` requires an `attending` response and `false` excludes those members.
   */
  eventId?: string;
  /** Member-safe directory mode; q never searches email. */
  directory?: boolean;
  id?: string;
  homeCity?: string;
  shelterId?: string;
  shiftTypeId?: string;
  limit?: number;
  offset?: number;
};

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
    if (filters.homeCity) conditions.push(ilike(profiles.homeCity, `%${escapeLikePattern(filters.homeCity)}%`));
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
    // The scope's shifts only (ADR-132): the event's, or the year's event-less ones, so two
    // same-year events never mix. Mirrors `shiftScopeWhere` in portal-data.
    const shiftScope = filters.eventId
      ? eq(shifts.eventId, filters.eventId)
      : filters.year === undefined
        ? undefined
        : and(eq(shifts.year, filters.year), isNull(shifts.eventId));
    if (filters.shiftTypeId && shiftScope) {
      const shiftIds = dbAdmin
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(eq(shifts.orgId, orgId), eq(shifts.shiftTypeId, filters.shiftTypeId), shiftScope));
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
    const like = `%${escapeLikePattern(search)}%`;
    conditions.push(
      or(
        memberNameSearch(profiles.name, search),
        ilike(filters.directory ? profiles.playaName : profiles.email, like),
      ) as SQL,
    );
  }

  // Event-scoped attendance (canonical event) takes precedence over the camp year. The list is
  // always limited to the event's visible participants (declined and cancelled rows count as no
  // participation); `attending` then refines within that set. A profile has at most one
  // participation per event (event_participations_org_event_profile_key), so one correlated
  // EXISTS on that row answers both questions.
  const { eventId } = filters;
  if (eventId) {
    const attendance =
      filters.attending === undefined
        ? []
        : [
            filters.attending
              ? eq(eventParticipations.attendanceResponse, "attending")
              : sql`${eventParticipations.attendanceResponse} IS DISTINCT FROM ${"attending"}`,
          ];
    conditions.push(
      exists(
        dbAdmin
          .select({ one: sql`1` })
          .from(eventParticipations)
          .where(
            and(
              eq(eventParticipations.profileId, profiles.id),
              eq(eventParticipations.orgId, orgId),
              eq(eventParticipations.eventId, eventId),
              inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
              ...attendance,
            ),
          ),
      ),
    );
  }
  // Attendance is a function of a camp-year row, not a profiles column. A
  // subquery keeps this one round trip and stays org-scoped.
  else if (filters.attending !== undefined && filters.year !== undefined) {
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
  year: number | null,
  options: { directory?: boolean; eventId?: string } = {},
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

  // When an event is selected, its participation response is the attendance shown
  // (and filtered on) for the page, and its participation details carry the shelter-wizard
  // state, both replacing the camp-year values (playa-0i3qp.11.2.69).
  if (options.eventId) {
    const participationRows = await dbAdmin
      .select({
        userId: eventParticipations.profileId,
        attendanceResponse: eventParticipations.attendanceResponse,
        shelterWizardDone: campParticipationDetails.shelterWizardDone,
      })
      .from(eventParticipations)
      .leftJoin(
        campParticipationDetails,
        and(
          eq(campParticipationDetails.orgId, eventParticipations.orgId),
          eq(campParticipationDetails.eventId, eventParticipations.eventId),
          eq(campParticipationDetails.participationId, eventParticipations.id),
        ),
      )
      .where(
        and(
          eq(eventParticipations.orgId, orgId),
          eq(eventParticipations.eventId, options.eventId),
          inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
          inArray(eventParticipations.profileId, profileIds),
        ),
      );
    const eventRows = new Map(participationRows.map((row) => [row.userId, row]));
    // Members without a visible row for the event have no response or wizard state for it, never
    // the camp-year one.
    for (const [userId, entry] of out) {
      const row = eventRows.get(userId);
      out.set(userId, {
        ...entry,
        attendanceResponse: row?.attendanceResponse ?? null,
        shelterWizardDone: row?.shelterWizardDone ?? null,
      });
    }
  }

  // Directory history is confirmed attendance only, and never needs admin shelter context.
  if (options.directory) return out;

  // The scope's shelters (ADR-132): an event's own, so a same-year event's shelter never counts;
  // otherwise the year's event-less ones (playa-0i3qp.11.2.69). No configured year and no event: no
  // shelter context.
  const shelterScope = options.eventId
    ? eq(shelters.eventId, options.eventId)
    : year === null
      ? undefined
      : and(eq(shelters.year, year), isNull(shelters.eventId));
  if (!shelterScope) return out;
  const scopeShelters = await dbAdmin
    .select({ id: shelters.id })
    .from(shelters)
    .where(and(eq(shelters.orgId, orgId), shelterScope));
  const shelterIds = scopeShelters.map((s) => s.id);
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
  /**
   * Restrict to these profiles, e.g. the members attending the caller's resolved scope. An empty
   * list matches no one. Omit for every directory member.
   */
  profileIds?: readonly string[];
}

/** Safe-projection directory list for an org. Selects ONLY display-safe columns (no PII).
 *  Excludes test accounts; restricts to directory roles; name-ordered. Optional name search
 *  and profile-id filter. Admin titles come from `teamScope`'s teams: the caller passes its
 *  resolved scope's year, never the server clock (playa-0i3qp.11.73). */
export async function listDirectoryProfiles(
  orgId: string,
  filters: DirectoryFilters,
  teamScope: AdminTeamScope,
): Promise<DirectoryProfileRow[]> {
  if (filters.profileIds?.length === 0) return [];
  const conditions: SQL[] = [
    eq(profiles.orgId, orgId),
    inArray(profiles.role, DIRECTORY_ROLES),
    eq(profiles.isTestAccount, false),
  ];

  const search = filters.search?.trim();
  if (search) {
    conditions.push(memberNameSearch(profiles.name, search));
  }
  if (filters.profileIds) {
    conditions.push(inArray(profiles.id, [...filters.profileIds]));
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

  const rows = await dbAdmin
    .select(selection)
    .from(profiles)
    .where(and(...conditions))
    .orderBy(asc(profiles.name));

  const teamNames = await getAdminTeamNamesByProfile(
    orgId,
    teamScope,
    rows.map((r) => r.id),
  );
  return rows.map((row) => ({ ...row, adminTitle: formatAdminTeamLabel(teamNames.get(row.id)) }));
}

export interface DirectoryMemberDetail extends DirectoryProfileRow {
  bio: string | null;
  /** null when the member hides socials (showSocialsInDirectory=false) or has none set. */
  socialMedia: Record<string, string> | null;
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
 *  bio, camp-year history, and socials — the last gated by the member's
 *  showSocialsInDirectory. Returns null when the id is not a directory-eligible member
 *  in the org. Arrival and departure are the caller's, from its resolved scope; admin
 *  titles come from `teamScope` (the event's teams, or the year's event-less ones), never the
 *  server clock (playa-0i3qp.11.73, playa-0i3qp.11.2.66). */
export async function getDirectoryMemberDetail(
  orgId: string,
  memberId: string,
  teamScope: AdminTeamScope,
): Promise<DirectoryMemberDetail | null> {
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

  const teamNames = await getAdminTeamNamesByProfile(orgId, teamScope, [memberId]);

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
    yearsAttended: yearRows.map((r) => r.year),
  };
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
