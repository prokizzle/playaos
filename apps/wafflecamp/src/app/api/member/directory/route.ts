import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { asOneToManyRows } from "@/lib/api/postgrest-embed-relations";
import { logError } from "@/lib/errors/logger";
import { getPlayaos } from "@/lib/playaos";
import { apiClientErrorResponse } from "@/lib/playaos/api-client-error-response";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend, resolveBackend } from "@/lib/playaos/flag";
import { buildIlikeOrFilter } from "@/lib/supabase/search-filter";
import { normalizeStoragePublicUrl } from "@/lib/supabase/storage";
import type { Tables } from "@/types/database";

const paginationInteger = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().safe());
const directoryQuerySchema = z.object({
  limit: paginationInteger.pipe(z.number().min(1)).transform((value) => Math.min(value, 100)),
  id: z.string().uuid().optional(),
  homeCity: z.string().min(1).max(200).optional(),
  shelterId: z.string().uuid().optional(),
  shiftTypeId: z.string().uuid().optional(),
  comingThisYear: z.enum(["true", "false"]).optional(),
  offset: paginationInteger.pipe(
    z
      .number()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER - 100),
  ),
});

type DirectoryCampYear = { user_id: string; year: number; attendance_response: string | null };
type LegacyDirectoryRow = Pick<
  Tables<"profiles">,
  | "id"
  | "name"
  | "playa_name"
  | "home_city"
  | "directory_name_display"
  | "social_media"
  | "show_socials_in_directory"
  | "profile_photo_path"
  | "year_joined"
  | "role"
  | "bio"
  | "is_747_alumni"
> & { member_camp_years?: DirectoryCampYear | DirectoryCampYear[] | null };

const DIRECTORY_CAMP_YEARS_EMBED = "user_id, year, attendance_response";

/**
 * GET /api/member/directory
 *
 * @see docs/adr/0001-embedded-member-camp-years-for-directory-filters.md
 *
 * Returns member directory with search and filter support.
 * Query params:
 *   - q: literal search query (name/playa name)
 *   - filter: "attending" (legacy alias), or comingThisYear=true|false
 *   - id, homeCity, shelterId, shiftTypeId: directory filters
 *   - limit: max results (default 50)
 *   - offset: pagination offset (default 0)
 */
export async function GET(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, supabase, error } = playaosAuth
    ? { user: playaosAuth.member, supabase: null, error: null }
    : await getAuthenticatedUser(request);

  if (error || !user || (!playaosAuth && !supabase)) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const { searchParams } = new URL(request.url);
    const searchQuery = searchParams.get("q");
    const filter = searchParams.get("filter");
    const pagination = directoryQuerySchema.safeParse({
      limit: searchParams.get("limit") ?? "50",
      offset: searchParams.get("offset") ?? "0",
      id: searchParams.get("id") ?? undefined,
      homeCity: searchParams.get("homeCity") ?? undefined,
      shelterId: searchParams.get("shelterId") ?? undefined,
      shiftTypeId: searchParams.get("shiftTypeId") ?? undefined,
      comingThisYear: searchParams.get("comingThisYear") ?? undefined,
    });
    if (!pagination.success) return apiError("Invalid directory query", 400);
    const { limit, offset, id, homeCity, shelterId, shiftTypeId, comingThisYear } = pagination.data;
    const attending =
      comingThisYear === undefined ? (filter === "attending" ? true : undefined) : comingThisYear === "true";
    if (resolveBackend("members") === "playaos") {
      const members = (playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? ""))
        .members;
      // One page per request — filters and paging are pushed to PlayaOS.
      const { items, total } = await members.listDirectoryPage({
        search: searchQuery ?? undefined,
        directoryMode: true,
        id,
        homeCity,
        shelterId,
        shiftTypeId,
        attending,
        limit,
        offset,
        // The mobile app's chosen event (playa-0i3qp.11.83). The API validates it.
        eventId: searchParams.get("eventId") || undefined,
      });
      return apiSuccess({
        members: items.map((row) => {
          const parts = (row.name ?? "").trim().split(/\s+/);
          const name = parts.length <= 1 ? parts[0] || "Unknown" : `${parts[0]} ${parts[parts.length - 1][0]}.`;
          return {
            id: row.id,
            name: row.role === "admin" ? row.name : name,
            playaName: row.playaName,
            homeCity: row.homeCity,
            directoryNameDisplay: row.directoryNameDisplay,
            showSocialsInDirectory: row.showSocialsInDirectory === true,
            socialMedia: row.showSocialsInDirectory === true ? row.socialMedia : null,
            profilePhotoUrl: row.profilePhotoPath,
            yearJoined: row.yearJoined ?? null,
            yearsAttended: [...row.yearsAttended].sort((a, b) => a - b),
            isAttendingThisYear: row.isAttendingThisYear,
            role: row.role,
            bio: row.bio ?? null,
            is747Alumni: row.is747,
          };
        }),
        total,
        limit,
        offset,
      });
    }
    if (!supabase) return apiError("Unauthorized", 401);
    const currentYear = new Date().getFullYear();

    const attendingFilter = attending === true;
    let selectFields = attendingFilter
      ? `id, name, playa_name, home_city, directory_name_display, social_media, show_socials_in_directory, profile_photo_path, year_joined, role, bio, is_747_alumni, member_camp_years!inner(${DIRECTORY_CAMP_YEARS_EMBED})`
      : `id, name, playa_name, home_city, directory_name_display, social_media, show_socials_in_directory, profile_photo_path, year_joined, role, bio, is_747_alumni, member_camp_years(${DIRECTORY_CAMP_YEARS_EMBED})`;

    if (shelterId) selectFields += ", shelter_assignments!shelter_assignments_user_id_fkey!inner(shelter_id)";
    if (shiftTypeId)
      selectFields +=
        ", shift_signups!shift_signups_user_id_fkey!inner(shifts!shift_signups_shift_id_fkey!inner(shift_type_id, year))";

    let query = supabase
      .from("profiles")
      .select(selectFields, { count: "exact" })
      .in("role", ["member", "admin"])
      .eq("is_test_account", false)
      .order("name", { ascending: true })
      .order("id", { ascending: true });

    if (attendingFilter) {
      query = query.eq("member_camp_years.year", currentYear).eq("member_camp_years.attendance_response", "attending");
    }

    if (searchQuery) {
      query = query.or(buildIlikeOrFilter(["name", "playa_name"], searchQuery.trim()));
    }

    if (id) query = query.eq("id", id);
    if (homeCity)
      query = query.ilike(
        "home_city",
        `%${homeCity.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")}%`,
      );
    // Legacy non-attending exclusion retains the existing annual-ID pattern.
    async function collectUserIds(
      read: (offset: number) => PromiseLike<{ data: { user_id: string }[] | null; error: unknown }>,
    ) {
      const ids: string[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await read(offset);
        if (error) throw error;
        ids.push(...(data ?? []).map((row) => row.user_id));
        if (!data || data.length < 1000) return ids;
      }
    }
    if (shelterId) query = query.eq("shelter_assignments.shelter_id", shelterId);
    if (shiftTypeId)
      query = query.eq("shift_signups.shifts.shift_type_id", shiftTypeId).eq("shift_signups.shifts.year", currentYear);
    if (attending === false) {
      const ids = await collectUserIds((at) =>
        supabase
          .from("member_camp_years")
          .select("user_id")
          .eq("year", currentYear)
          .eq("attendance_response", "attending")
          .order("id")
          .range(at, at + 999),
      );
      if (ids.length) query = query.not("id", "in", `(${ids.join(",")})`);
    }

    query = query.range(offset, offset + limit - 1);

    const { data: members, error: queryError, count } = await query;

    if (queryError) {
      throw queryError;
    }

    // Dynamic embedded select strings cannot be inferred by the PostgREST type parser.
    // Keep the selected profile allowlist explicit at this boundary.
    const rows = (members ?? []) as unknown as LegacyDirectoryRow[];

    // Inner-join + filters on the embed only return the matching mcy row(s), not full history;
    // fetch all camp years for this page of profiles (small .in) so yearsAttended is complete.
    const campYearsByUserId = new Map<
      string,
      { user_id: string; year: number; attendance_response: string | null }[]
    >();
    if (attendingFilter && rows.length > 0) {
      const pageIds = rows.map((member) => member.id);
      const { data: yearRows, error: yearError } = await supabase
        .from("member_camp_years")
        .select("user_id, year, attendance_response")
        .in("user_id", pageIds);
      if (yearError) {
        logError(yearError, { action: "member/directory.attendingYearHistory" });
        return apiError("Failed to fetch camp year data", 500);
      }
      for (const r of yearRows || []) {
        const list = campYearsByUserId.get(r.user_id) ?? [];
        list.push(r);
        campYearsByUserId.set(r.user_id, list);
      }
    }

    return apiSuccess({
      members: rows.map(({ member_camp_years: cyRel, ...profile }) => {
        type CyRow = { user_id: string; year: number; attendance_response: string | null };
        const fromPage = campYearsByUserId.get(profile.id);
        const campYears = attendingFilter ? (fromPage ?? asOneToManyRows<CyRow>(cyRel)) : asOneToManyRows<CyRow>(cyRel);
        const isAdmin = profile.role === "admin";
        const parts = (profile.name || "").trim().split(/\s+/);
        const abbreviatedName =
          parts.length <= 1 ? parts[0] || "Unknown" : `${parts[0]} ${parts[parts.length - 1][0]}.`;
        return {
          id: profile.id,
          name: isAdmin ? profile.name : abbreviatedName,
          playaName: profile.playa_name,
          homeCity: profile.home_city,
          directoryNameDisplay: profile.directory_name_display,
          showSocialsInDirectory: profile.show_socials_in_directory === true,
          socialMedia: profile.show_socials_in_directory === true ? profile.social_media : null,
          profilePhotoUrl: profile.profile_photo_path ? normalizeStoragePublicUrl(profile.profile_photo_path) : null,
          yearJoined: profile.year_joined,
          yearsAttended: campYears
            .filter((c) => c.attendance_response === "attending")
            .map((c) => c.year)
            .sort((a, b) => a - b),
          isAttendingThisYear: campYears.some((c) => c.year === currentYear && c.attendance_response === "attending"),
          role: profile.role,
          bio: profile.bio,
          is747Alumni: profile.is_747_alumni,
        };
      }),
      total: count || 0,
      limit,
      offset,
    });
  } catch (err) {
    if (err instanceof ApiClientError) return apiClientErrorResponse(err);
    logError(err, { action: "member/directory" });
    return apiError("Failed to fetch directory", 500);
  }
}
