import { ApiClientError, type Member as ApiMember, type PlayaOSClient } from "@playaos/api-client";

import { asOneToManyRows } from "@/lib/api/postgrest-embed-relations";
import { isValidAttendanceResponse } from "@/lib/contracts/attendance";
import { buildIlikeOrFilter, MEMBER_SEARCH_COLUMNS } from "@/lib/supabase/search-filter";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";
import { type AdminMemberOperations, buildAdminMemberOperations } from "./members-admin";
import { buildSelfProfileOperations, type SelfProfileOperations } from "./self-profile";

/** Camp-year columns embedded in the legacy admin member query. */
const ADMIN_CAMP_YEARS_EMBED = "user_id, year, attendance_response, shelter_wizard_done";
type AdminCampYearEmbed = {
  user_id: string;
  year: number;
  attendance_response: string | null;
  shelter_wizard_done: boolean;
};

/** The v1 list sort column names differ from the legacy `sortBy` values. */
type ApiSortColumn = "name" | "email" | "role" | "status" | "createdAt";
function toApiSortColumn(sortBy: string | undefined): ApiSortColumn | undefined {
  if (!sortBy) return undefined;
  return (sortBy === "created_at" ? "createdAt" : sortBy) as ApiSortColumn;
}

/**
 * Normalized member profile — the fields **both** backends can supply.
 *
 * The legacy `profiles` row carries more (admin columns, directory display
 * preferences, `is_test_account`, camp-year overlays held in a second table);
 * `GET /members/{id}` returns a curated subset. The facade returns only the
 * intersection on purpose: a call site that needs a legacy-only column stays on
 * the legacy read until the API exposes it, rather than the facade silently
 * dropping it. Adding a field here without adding it to the API is a bug.
 */
export interface MemberProfile {
  id: string;
  firstName: string;
  lastName: string;
  name: string | null;
  email: string;
  phone: string | null;
  role: string | null;
  status: string | null;
  playaName: string | null;
  profilePhotoPath: string | null;
  adminRoles: string[];
  isDeveloper: boolean;
  yearJoined: number | null;
  burningManBefore?: boolean | null;
}

/**
 * Display-safe directory row (PLA-1189) — the camp directory's projection. No
 * PII beyond what the directory shows; `socialMedia` is null when the member
 * hides their socials or has none set (the API gates it too).
 */
export interface DirectoryEntry {
  id: string;
  name: string | null;
  playaName: string | null;
  directoryNameDisplay: string | null;
  profilePhotoPath: string | null;
  email: string | null;
  homeCity: string | null;
  role: string | null;
  /** 747-alumni badge flag (PLA-1189). */
  is747: boolean;
  socialMedia: Record<string, unknown> | null;
  showSocialsInDirectory: boolean;
  yearsAttended: number[];
  bio?: string | null;
  yearJoined?: number | null;
  isAttendingThisYear: boolean;
}

/** Admin members-table row — the shape `/api/admin/members` returned (PLA-1189). */
export interface AdminMemberRow {
  id: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string;
  phone: string | null;
  role: string | null;
  status: string | null;
  adminRoles: string[] | null;
  isAttendingThisYear: boolean | null;
  attendanceResponse: "attending" | "not_attending" | "undecided" | null;
  shelterWizardDone: boolean | null;
  shelterAssignmentStatus: "confirmed" | "pending" | null;
  invitedAt: string | null;
  createdAt: string | null;
}

export interface AdminMemberList {
  members: AdminMemberRow[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminMemberListParams {
  includeAllRoles?: boolean;
  includeAllStatuses?: boolean;
  /** A specific role, or `"all"` → admin+member (applicants have their own page). */
  role?: string;
  /** A specific status, or `"all"` → active+inactive. */
  status?: string;
  attending?: "true" | "false" | "all";
  search?: string;
  /** Legacy snake_case sort key (`created_at`) or a v1 camelCase column. */
  sortBy?: string;
  sortOrder?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

export interface DirectoryPageParams {
  /** Explicit safe projection and name/playa-name search (ADR-106). */
  directoryMode?: boolean;
  id?: string;
  homeCity?: string;
  shelterId?: string;
  shiftTypeId?: string;
  attending?: boolean;
  search?: string;
  attendingOnly?: boolean;
  /** Directory mode only: the event to read; without it the API resolves its camp year (ADR-132). */
  eventId?: string;
  limit: number;
  offset: number;
}

export interface DirectoryPage {
  items: DirectoryEntry[];
  total: number;
}

export interface MembersDomain extends SelfProfileOperations, AdminMemberOperations {
  /**
   * Full member profile by id. Pass the literal `"me"` for the acting member
   * (PLA-1195) — non-admins may fetch only themselves over the API.
   */
  getById(id: string): Promise<MemberProfile | null>;
  /**
   * Directory listing. `role` selects the regular members (`member`, the
   * default) or the "Waffle Council" block (`admin`). Display-safe.
   */
  listDirectory(input?: {
    search?: string;
    attendingOnly?: boolean;
    role?: "member" | "admin";
    /** A selected event (ADR-132): the API then lists that event's participants. Omitted, as before. */
    scope?: { eventId: string; year?: number };
  }): Promise<DirectoryEntry[]>;
  /**
   * One page of the combined member + admin directory (the mobile directory
   * API), ordered by name, with the filtered `total`. Explicit directory mode
   * searches names/playa names and never returns private/admin profile details.
   */
  listDirectoryPage(input: DirectoryPageParams): Promise<DirectoryPage>;
  /** Admin members table: filtered, sorted, offset-paginated, with `total`. */
  listAdmin(input?: AdminMemberListParams): Promise<AdminMemberList>;
}

function fromApiDirectory(member: ApiMember): DirectoryEntry {
  return {
    id: member.id,
    name: member.name,
    playaName: member.playaName ?? null,
    directoryNameDisplay: member.directoryNameDisplay ?? null,
    profilePhotoPath: member.profilePhotoPath ?? null,
    email: member.email ?? null,
    homeCity: member.homeCity ?? null,
    role: member.role,
    is747: member.is747Alumni === true,
    socialMedia: member.socialMedia ?? null,
    showSocialsInDirectory: member.showSocialsInDirectory === true,
    yearsAttended: member.yearsAttended ?? [],
    bio: member.bio ?? null,
    yearJoined: member.yearJoined ?? null,
    isAttendingThisYear: member.attendanceResponse === "attending",
  };
}

function fromApiAdminRow(member: ApiMember): AdminMemberRow {
  return {
    id: member.id,
    name: member.name,
    firstName: member.firstName,
    lastName: member.lastName,
    email: member.email,
    phone: member.phone ?? null,
    role: member.role,
    status: member.status,
    adminRoles: member.adminRoles ?? null,
    isAttendingThisYear: member.attendanceResponse === "attending",
    attendanceResponse: (member.attendanceResponse as AdminMemberRow["attendanceResponse"]) ?? null,
    shelterWizardDone: member.shelterWizardDone ?? null,
    shelterAssignmentStatus: member.shelterAssignmentStatus ?? null,
    invitedAt: member.invitedAt ?? null,
    createdAt: member.createdAt,
  };
}

function fromApi(member: ApiMember): MemberProfile {
  return {
    id: member.id,
    firstName: member.firstName,
    lastName: member.lastName,
    name: member.name,
    email: member.email,
    phone: member.phone ?? null,
    role: member.role,
    status: member.status,
    playaName: member.playaName ?? null,
    profilePhotoPath: member.profilePhotoPath ?? null,
    adminRoles: member.adminRoles ?? [],
    isDeveloper: member.isDeveloper ?? false,
    yearJoined: member.yearJoined ?? null,
    burningManBefore: member.burningManBefore ?? null,
  };
}

/** PlayaOS over REST: `GET /members/{id}`, authorized by the bound member token. */
function playaosMembers(getClient: () => PlayaOSClient): MembersDomain {
  return {
    ...buildSelfProfileOperations(getClient, "playaos"),
    ...buildAdminMemberOperations(getClient, "playaos"),
    async getById(id) {
      try {
        return fromApi(await getClient().members.get(id));
      } catch (error) {
        // A missing profile or a rejected/expired member token is "no row", not
        // a facade failure — mirror the legacy `null` return.
        if (error instanceof ApiClientError && (error.status === 404 || error.status === 401)) return null;
        throw error;
      }
    },
    async listDirectory(input) {
      const rows: DirectoryEntry[] = [];
      let offset = 0;
      while (true) {
        const page = await getClient().members.list({
          role: input?.role ?? "member",
          q: input?.search,
          attending: input?.attendingOnly ? "true" : undefined,
          ...input?.scope,
          limit: 100,
          offset,
          sortBy: "name",
          sortOrder: "asc",
        });
        rows.push(...page.data.map(fromApiDirectory));
        offset += page.data.length;
        if (page.data.length < 100 || offset >= page.total) break;
      }
      return rows;
    },
    async listDirectoryPage({
      search,
      attendingOnly,
      limit,
      offset,
      directoryMode,
      id,
      homeCity,
      shelterId,
      shiftTypeId,
      attending,
      eventId,
    }) {
      if (directoryMode) {
        // SDK 0.56 serializes additive list params unchanged. Use this bridge until
        // the typed members.directory method is published; never fetch private details.
        const params = {
          directory: "true" as const,
          q: search,
          id,
          homeCity,
          shelterId,
          shiftTypeId,
          attending: attending === undefined ? undefined : attending ? ("true" as const) : ("false" as const),
          eventId,
          limit,
          offset,
        };
        const page = await getClient().members.list(params);
        return { items: page.data.map(fromApiDirectory), total: page.total };
      }
      const filters = {
        roles: "admin,member",
        attending: attendingOnly ? ("true" as const) : undefined,
        sortBy: "name" as const,
        sortOrder: "asc" as const,
      };
      if (!search) {
        const page = await getClient().members.list({ ...filters, limit, offset });
        return { items: page.data.map(fromApiDirectory), total: page.total };
      }
      // The API's `q` matches name OR email; the directory searches names only
      // (legacy parity, and no email-match oracle for members). `q` narrows the
      // transfer to the matches, then the name check and the page apply here.
      const needle = search.toLowerCase();
      const matches: DirectoryEntry[] = [];
      let at = 0;
      while (true) {
        const page = await getClient().members.list({ ...filters, q: search, limit: 100, offset: at });
        matches.push(
          ...page.data.map(fromApiDirectory).filter((row) => (row.name ?? "").toLowerCase().includes(needle)),
        );
        at += page.data.length;
        if (page.data.length < 100 || at >= page.total) break;
      }
      return { items: matches.slice(offset, offset + limit), total: matches.length };
    },
    async listAdmin(input = {}) {
      const limit = input.limit ?? 50;
      const offset = input.offset ?? 0;
      // "all" is admin+member / active+inactive — the multi-value filters added in
      // playa-os #2094 (PLA-1189). The table's default is exactly this.
      const page = await getClient().members.list({
        roles: input.includeAllRoles ? undefined : input.role && input.role !== "all" ? input.role : "admin,member",
        statuses: input.includeAllStatuses
          ? undefined
          : input.status && input.status !== "all"
            ? input.status
            : "active,inactive",
        q: input.search || undefined,
        sortBy: toApiSortColumn(input.sortBy),
        sortOrder: input.sortOrder,
        attending: input.attending === "true" || input.attending === "false" ? input.attending : undefined,
        limit,
        offset,
      });
      return { members: page.data.map(fromApiAdminRow), total: page.total, limit, offset };
    },
  };
}

/** Legacy: the existing Supabase `profiles` read, moved behind the operation. */
/** Legacy directory row shape — the columns the review-checked select below returns. */
interface LegacyDirectoryRow {
  id: string;
  name: string | null;
  playa_name: string | null;
  directory_name_display: string | null;
  profile_photo_path: string | null;
  email: string | null;
  home_city: string | null;
  role: string | null;
  is_747_alumni: boolean | null;
  social_media: unknown;
  show_socials_in_directory: boolean | null;
}

/** Camp-year columns embedded in the paged directory read. */
const DIRECTORY_CAMP_YEARS_EMBED = "user_id, year, attendance_response";
type DirectoryCampYear = { user_id: string; year: number; attendance_response: string | null };

/** Legacy paged-directory row — the columns `listDirectoryPage` selects. */
interface LegacyDirectoryPageRow {
  id: string;
  name: string | null;
  profile_photo_path: string | null;
  year_joined: number | null;
  role: string | null;
  bio: string | null;
  is_747_alumni: boolean | null;
  member_camp_years?: DirectoryCampYear | DirectoryCampYear[] | null;
}

/**
 * Legacy camp-year map for the directory: years attended, and whether the member
 * is attending the current year. Mirrors the page's existing reads so the swap is
 * behaviour-neutral.
 */
async function legacyCampYears(
  supabase: Awaited<ReturnType<typeof createClient>>,
): Promise<{ currentYear: number; years: Map<string, number[]>; attending: Set<string> }> {
  // The page keys "this year" off the calendar year; keep parity until the page
  // moves to the org's active camp year (the `playaos` half already uses it).
  const currentYear = new Date().getFullYear();
  const { data } = await supabase.from("member_camp_years").select("user_id, year, attendance_response");

  const years = new Map<string, number[]>();
  const attending = new Set<string>();
  for (const row of data ?? []) {
    const prior = years.get(row.user_id) ?? [];
    prior.push(row.year);
    years.set(row.user_id, prior);
    if (row.year === currentYear && row.attendance_response === "attending") attending.add(row.user_id);
  }
  return { currentYear, years, attending };
}

function legacyMembers(): MembersDomain {
  return {
    ...buildAdminMemberOperations(() => {
      throw new Error("Legacy admin called REST");
    }, "legacy"),
    ...buildSelfProfileOperations(() => {
      throw new Error("Legacy profile requested REST");
    }, "legacy"),
    async getById(id) {
      const supabase = await createClient();

      // Resolve the acting member for `"me"` the same way the session domain
      // does, so both backends accept the literal.
      let profileId = id;
      if (id === "me") {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session?.user.id) return null;
        profileId = session.user.id;
      }

      const { data, error } = await supabase
        .from("profiles")
        .select(
          "id, first_name, last_name, name, email, phone, role, status, playa_name, profile_photo_path, admin_roles, is_developer, year_joined, burning_man_before",
        )
        .eq("id", profileId)
        .single();
      if (error || !data) return null;

      return {
        id: data.id,
        firstName: data.first_name,
        lastName: data.last_name,
        name: data.name,
        email: data.email,
        phone: data.phone ?? null,
        role: data.role,
        status: data.status,
        playaName: data.playa_name ?? null,
        profilePhotoPath: data.profile_photo_path ?? null,
        adminRoles: Array.isArray(data.admin_roles) ? data.admin_roles : [],
        isDeveloper: data.is_developer === true,
        yearJoined: data.year_joined ?? null,
        burningManBefore: data.burning_man_before ?? null,
      };
    },

    async listDirectory(input) {
      const supabase = await createClient();
      const { years, attending } = await legacyCampYears(supabase);

      let query = supabase
        .from("profiles")
        .select(
          "id, name, playa_name, directory_name_display, profile_photo_path, email, home_city, role, is_747_alumni, social_media, show_socials_in_directory",
        )
        .eq("role", input?.role ?? "member")
        .neq("is_test_account", true)
        .order("name");

      const search = input?.search?.trim();
      if (search) query = query.ilike("name", `%${search}%`);

      if (input?.attendingOnly) {
        // No attendees this year short-circuits to an empty page rather than
        // dropping the filter (which would return everyone).
        query = query.in("id", attending.size > 0 ? Array.from(attending) : ["00000000-0000-0000-0000-000000000000"]);
      }

      const { data } = await query;
      return ((data ?? []) as LegacyDirectoryRow[]).map((row) => ({
        id: row.id,
        name: row.name,
        playaName: row.playa_name,
        directoryNameDisplay: row.directory_name_display,
        profilePhotoPath: row.profile_photo_path,
        email: row.email ?? null,
        homeCity: row.home_city,
        role: row.role,
        is747: row.is_747_alumni === true,
        socialMedia: row.show_socials_in_directory ? (row.social_media as Record<string, unknown> | null) : null,
        showSocialsInDirectory: row.show_socials_in_directory === true,
        yearsAttended: years.get(row.id) ?? [],
        isAttendingThisYear: attending.has(row.id),
      }));
    },

    // The same query as the legacy branch of /api/member/directory, on the
    // cookie session client: name-ordered, offset-paged, with an exact count.
    async listDirectoryPage({ search, attendingOnly, limit, offset }) {
      const supabase = await createClient();
      const currentYear = new Date().getFullYear();
      const embed = `member_camp_years${attendingOnly ? "!inner" : ""}(${DIRECTORY_CAMP_YEARS_EMBED})`;
      let query = supabase
        .from("profiles")
        .select(`id, name, profile_photo_path, year_joined, role, bio, is_747_alumni, ${embed}`, { count: "exact" })
        .in("role", ["member", "admin"])
        .order("name", { ascending: true });
      if (attendingOnly) {
        query = query
          .eq("member_camp_years.year", currentYear)
          .eq("member_camp_years.attendance_response", "attending");
      }
      if (search) query = query.ilike("name", `%${search}%`);
      const { data, error, count } = await query.range(offset, offset + limit - 1);
      if (error) throw error;
      const rows = (data ?? []) as unknown as LegacyDirectoryPageRow[];

      // The inner join returns only the matching camp-year row; read the full
      // history for this page so `yearsAttended` is complete.
      const history = new Map<string, DirectoryCampYear[]>();
      if (attendingOnly && rows.length > 0) {
        const { data: yearRows, error: yearError } = await supabase
          .from("member_camp_years")
          .select(DIRECTORY_CAMP_YEARS_EMBED)
          .in(
            "user_id",
            rows.map((row) => row.id),
          );
        if (yearError) throw yearError;
        for (const row of (yearRows ?? []) as DirectoryCampYear[]) {
          history.set(row.user_id, [...(history.get(row.user_id) ?? []), row]);
        }
      }

      const items = rows.map((row): DirectoryEntry => {
        const campYears =
          (attendingOnly && history.get(row.id)) || asOneToManyRows<DirectoryCampYear>(row.member_camp_years);
        return {
          id: row.id,
          name: row.name,
          playaName: null,
          directoryNameDisplay: null,
          profilePhotoPath: row.profile_photo_path,
          email: null,
          homeCity: null,
          role: row.role,
          is747: row.is_747_alumni === true,
          socialMedia: null,
          showSocialsInDirectory: false,
          yearsAttended: campYears
            .filter((c) => c.attendance_response === "attending")
            .map((c) => c.year)
            .sort((a, b) => a - b),
          bio: row.bio,
          yearJoined: row.year_joined,
          isAttendingThisYear: campYears.some((c) => c.year === currentYear && c.attendance_response === "attending"),
        };
      });
      return { items, total: count || 0 };
    },

    // Moved verbatim from /api/admin/members (PLA-1189) so the route can become a
    // thin adapter and `legacy` stays exercised under the flag.
    async listAdmin(input = {}) {
      const serviceClient = createServiceClient();
      const limit = input.limit ?? 50;
      const offset = input.offset ?? 0;
      const currentYear = new Date().getFullYear();
      const attending = input.attending ?? "all";

      let notAttendingExcludeIds: string[] | null = null;
      if (attending === "false") {
        const { data, error } = await serviceClient
          .from("member_camp_years")
          .select("user_id")
          .eq("year", currentYear)
          .eq("attendance_response", "attending");
        // Preserved from the route: a failed attendance read must surface, not
        // silently drop the filter (which would return everyone).
        if (error) throw error;
        notAttendingExcludeIds = (data ?? []).map((r) => r.user_id);
      }

      const baseSelect =
        "id, name, first_name, last_name, email, phone, role, status, admin_roles, invited_at, created_at";
      const selectForMembers =
        attending === "true"
          ? `${baseSelect}, member_camp_years!inner(${ADMIN_CAMP_YEARS_EMBED})`
          : `${baseSelect}, member_camp_years(${ADMIN_CAMP_YEARS_EMBED})`;

      let query = serviceClient
        .from("profiles")
        .select(selectForMembers, { count: "exact" })
        .neq("is_test_account", true)
        .order(input.sortBy ?? "created_at", { ascending: input.sortOrder === "asc" });

      if (input.role && input.role !== "all") {
        query = query.eq("role", input.role);
      } else {
        query = query.in("role", ["admin", "member"]);
      }

      if (input.status && input.status !== "all") {
        query = query.eq("status", input.status);
      } else {
        query = query.in("status", ["active", "inactive"]);
      }

      if (attending === "true") {
        query = query
          .eq("member_camp_years.year", currentYear)
          .eq("member_camp_years.attendance_response", "attending");
      } else if (attending === "false" && notAttendingExcludeIds && notAttendingExcludeIds.length > 0) {
        query = query.not("id", "in", `(${notAttendingExcludeIds.join(",")})`);
      }

      if (input.search) {
        query = query.or(buildIlikeOrFilter(MEMBER_SEARCH_COLUMNS, input.search));
      }

      query = query.range(offset, offset + limit - 1);

      const { data: members, error, count } = await query;
      if (error) throw error;

      const memberIds = (members ?? []).map((m) => m.id);
      const shelterStatusMap = new Map<string, "confirmed" | "pending">();
      if (memberIds.length > 0) {
        const { data: yearShelters } = await serviceClient.from("shelters").select("id").eq("year", currentYear);
        const yearShelterIds = (yearShelters ?? []).map((s) => s.id);
        if (yearShelterIds.length > 0) {
          const { data: assignments } = await serviceClient
            .from("shelter_assignments")
            .select("user_id, status")
            .in("user_id", memberIds)
            .in("shelter_id", yearShelterIds);
          for (const assignment of assignments ?? []) {
            const existing = shelterStatusMap.get(assignment.user_id);
            // Prefer "confirmed" over "pending".
            if (!existing || (existing === "pending" && assignment.status === "confirmed")) {
              shelterStatusMap.set(assignment.user_id, assignment.status === "confirmed" ? "confirmed" : "pending");
            }
          }
        }
      }

      const isAttendingFilter = attending === "true" || attending === "false";

      return {
        members: (members ?? []).map((m) => {
          const { member_camp_years: cyRel, ...profile } = m as typeof m & {
            member_camp_years?: AdminCampYearEmbed | AdminCampYearEmbed[];
          };
          const campRows = asOneToManyRows<AdminCampYearEmbed>(cyRel);
          const forCurrentYear = campRows.find((r) => r.year === currentYear);
          const response = forCurrentYear?.attendance_response;
          return {
            id: profile.id,
            name: profile.name,
            firstName: profile.first_name,
            lastName: profile.last_name,
            email: profile.email,
            phone: profile.phone,
            role: profile.role,
            status: profile.status,
            adminRoles: profile.admin_roles,
            isAttendingThisYear: isAttendingFilter ? attending === "true" : null,
            attendanceResponse: response && isValidAttendanceResponse(response) ? response : null,
            shelterWizardDone: forCurrentYear?.shelter_wizard_done ?? null,
            shelterAssignmentStatus: shelterStatusMap.get(profile.id) ?? null,
            invitedAt: profile.invited_at,
            createdAt: profile.created_at,
          };
        }),
        total: count ?? 0,
        limit,
        offset,
      };
    },
  };
}

export function buildMembersDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("members"),
): MembersDomain {
  return backend === "playaos" ? playaosMembers(getClient) : legacyMembers();
}
