import type {
  MemberDuesStatus as ApiDuesStatus,
  DailyHeadcount as ApiHeadcount,
  PlayaOSClient,
} from "@playaos/api-client";

import { createClient, createServiceClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";

/**
 * Reports rows. The `/admin/reports/*` pages already consume the legacy
 * snake_case shapes, so the facade's normalized shape matches them — the swap
 * must not rewrite the pages (PLA-1189). The readiness report stays on the gates
 * domain and is not part of this.
 */
export interface MealHeadcountRow {
  org_id: string | null;
  date_value: string | null;
  total_present: number | null;
  vegans: number | null;
  vegetarians: number | null;
  gluten_free: number | null;
  dairy_free: number | null;
  nut_allergies: number | null;
  other_restrictions: number | null;
  unknown_dates: number | null;
  projected_present: number | null;
}

export interface EngagementMemberRow {
  user_id: string | null;
  name: string | null;
  email: string | null;
  member_status: string | null;
  attendance_response: string | null;
  has_logged_in: boolean | null;
  has_paid_base_dues: boolean | null;
}

export interface BuildStrikeRow {
  user_id: string;
  name: string;
  email: string;
  is_build_week: boolean | null;
  is_strike: boolean | null;
  build_arrival_date: string | null;
  departure_date: string | null;
  app_build_arrival: string | null;
  app_build_skills: string | null;
  app_strike_departure: string | null;
  app_strike_help: string | null;
}

export interface ReportsDomain {
  /** Daily census for the meals report, newest-ordered by date. */
  listMealHeadcount(): Promise<MealHeadcountRow[]>;
  /** Member engagement rows (login / RSVP / dues). */
  getEngagement(): Promise<EngagementMemberRow[]>;
  /** Build/strike availability for a camp year. */
  getBuildStrike(input: { year: number }): Promise<BuildStrikeRow[]>;
}

const PAGE_LIMIT = 100;
const MAX_PAGES = 20;

function fromApiHeadcount(row: ApiHeadcount): MealHeadcountRow {
  return {
    org_id: row.orgId,
    date_value: row.dateValue,
    total_present: row.totalPresent,
    vegans: row.vegans,
    vegetarians: row.vegetarians,
    gluten_free: row.glutenFree,
    dairy_free: row.dairyFree,
    nut_allergies: row.nutAllergies,
    other_restrictions: row.otherRestrictions,
    unknown_dates: row.unknownDates,
    projected_present: row.projectedPresent,
  };
}

function fromApiDues(row: ApiDuesStatus): EngagementMemberRow {
  return {
    user_id: row.userId,
    name: row.name,
    email: row.email,
    member_status: row.memberStatus,
    attendance_response: row.attendanceResponse,
    has_logged_in: row.hasLoggedIn,
    has_paid_base_dues: row.hasPaidBaseDues,
  };
}

/** PlayaOS over REST: reuses `/logistics/headcount`, `/admin/dues/status`, `/reports/build-strike`. */
function playaosReports(getClient: () => PlayaOSClient): ReportsDomain {
  return {
    async listMealHeadcount() {
      const client = getClient();
      const rows: ApiHeadcount[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const result = await client.logistics.headcount({ limit: PAGE_LIMIT, cursor });
        rows.push(...result.data);
        if (!result.nextCursor) break;
        cursor = result.nextCursor;
      }
      return rows.map(fromApiHeadcount);
    },
    async getEngagement() {
      return (await getClient().admin.dues.status()).map(fromApiDues);
    },
    async getBuildStrike({ year }) {
      return (await getClient().reports.buildStrike({ year })).map((row) => ({
        user_id: row.userId,
        name: row.name ?? "Unknown",
        email: row.email ?? "—",
        is_build_week: row.isBuildWeek,
        is_strike: row.isStrike,
        build_arrival_date: row.buildArrivalDate,
        departure_date: row.departureDate,
        app_build_arrival: row.appBuildArrival,
        app_build_skills: row.appBuildSkills,
        app_strike_departure: row.appStrikeDeparture,
        app_strike_help: row.appStrikeHelp,
      }));
    },
  };
}

/** Legacy: the pages' Supabase reads, moved behind the operations. */
function legacyReports(): ReportsDomain {
  return {
    async listMealHeadcount() {
      const supabase = createServiceClient();
      const { data } = await supabase.from("daily_headcount").select("*").order("date_value");
      return (data ?? []) as unknown as MealHeadcountRow[];
    },

    async getEngagement() {
      const supabase = (await createClient()) as unknown as {
        from: (table: string) => {
          select: (columns: string) => {
            order: (column: string) => Promise<{ data: EngagementMemberRow[] | null; error: unknown }>;
          };
        };
      };
      const { data, error } = await supabase
        .from("member_dues_status")
        .select("user_id, name, email, member_status, attendance_response, has_logged_in, has_paid_base_dues")
        .order("name");
      if (error) throw new Error("Failed to load engagement data");
      return data ?? [];
    },

    async getBuildStrike({ year }) {
      const supabase = createServiceClient();
      const { data: mcyRows, error: mcyError } = await supabase
        .from("member_camp_years")
        .select(
          "user_id, is_build_week, is_strike, build_arrival_date, departure_date, profiles!inner(id, name, email)",
        )
        .eq("year", year)
        .or("is_build_week.eq.true,is_strike.eq.true");
      if (mcyError) throw new Error(`Failed to load build/strike availability: ${mcyError.message}`);

      const userIds = [...new Set((mcyRows ?? []).map((row) => row.user_id))];
      const appByUser = new Map<
        string,
        {
          build_arrival: string | null;
          build_skills: string | null;
          strike_departure: string | null;
          strike_help: string | null;
        }
      >();
      if (userIds.length > 0) {
        const { data: appRows, error: appError } = await supabase
          .from("applications")
          .select("user_id, build_arrival, build_skills, strike_departure, strike_help")
          .eq("year", year)
          .in("user_id", userIds);
        if (appError) throw new Error(`Failed to load current-year applications: ${appError.message}`);
        for (const app of appRows ?? []) {
          if (app.user_id) appByUser.set(app.user_id, app);
        }
      }

      return (mcyRows ?? []).map((row) => {
        const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
        const app = appByUser.get(row.user_id);
        return {
          user_id: row.user_id,
          name: profile?.name ?? "Unknown",
          email: profile?.email ?? "—",
          is_build_week: row.is_build_week,
          is_strike: row.is_strike,
          build_arrival_date: row.build_arrival_date,
          departure_date: row.departure_date,
          app_build_arrival: app?.build_arrival ?? null,
          app_build_skills: app?.build_skills ?? null,
          app_strike_departure: app?.strike_departure ?? null,
          app_strike_help: app?.strike_help ?? null,
        };
      });
    },
  };
}

export function buildReportsDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("reports"),
): ReportsDomain {
  return backend === "playaos" ? playaosReports(getClient) : legacyReports();
}
