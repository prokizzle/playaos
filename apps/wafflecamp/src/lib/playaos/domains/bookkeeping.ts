import type { CampYearWithCounts as ApiCampYear, BookkeepingOperationResult, PlayaOSClient } from "@playaos/api-client";

import { createServiceClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";

/**
 * Bookkeeping rows. The pages already consume the legacy snake_case shape, so
 * the facade's normalized shape matches it — the swap must not rewrite the pages
 * (PLA-1189). Year-close writes follow the same backend switch.
 */
export interface BookkeepingYearRow {
  year: number;
  status: "planning" | "active" | "finalized";
  started_at: string | null;
  finalized_at: string | null;
  rolled_from_year: number | null;
  lessons_learned: string | null;
  memberCount: number;
  dateCount: number;
}

export interface BookkeepingExportPreviewRow {
  year: number | null;
  memberCount: number;
  menuCount: number;
  shelterCount: number;
}

export interface BookkeepingDomain {
  syncGoogleSheets: PlayaOSClient["bookkeeping"]["syncGoogleSheets"];
  adminOperation: PlayaOSClient["bookkeeping"]["adminOperation"];
  /** Camp years with per-year member/date counts. */
  listYears(): Promise<BookkeepingYearRow[]>;
  /** Ops-binder export preview counts for a year (defaults to the operational year). */
  getExportPreview(input?: { year?: number }): Promise<BookkeepingExportPreviewRow>;
}

function fromApiYear(row: ApiCampYear): BookkeepingYearRow {
  return {
    year: row.year,
    status: row.status,
    started_at: row.startedAt,
    finalized_at: row.finalizedAt,
    rolled_from_year: row.rolledFromYear,
    lessons_learned: row.lessonsLearned,
    memberCount: row.memberCount,
    dateCount: row.dateCount,
  };
}

/** PlayaOS over REST: `GET /bookkeeping/years` + `/bookkeeping/export-preview`. */
function playaosBookkeeping(getClient: () => PlayaOSClient): BookkeepingDomain {
  return {
    syncGoogleSheets: (opts) => getClient().bookkeeping.syncGoogleSheets(opts),
    adminOperation: (input, opts) => getClient().bookkeeping.adminOperation(input, opts),
    async listYears() {
      return (await getClient().bookkeeping.years()).map(fromApiYear);
    },
    async getExportPreview(input) {
      return getClient().bookkeeping.exportPreview(input?.year ? { year: input.year } : undefined);
    },
  };
}

/** Legacy: the pages' Supabase reads, moved behind the operations. */
function legacyBookkeeping(): BookkeepingDomain {
  return {
    async syncGoogleSheets() {
      const { syncGoogleSheets } = await import("@/app/(portal)/admin/bookkeeping/exports/sheets-actions");
      const result = await syncGoogleSheets();
      if (!result.success) throw new Error(result.error);
      // The legacy export is always the camp's active year, never an event.
      return { ...result.data, eventId: null };
    },
    async adminOperation(input) {
      // The legacy database has no canonical events, so a year has no event link to re-check.
      if (input.action === "resync") return { success: true, year: input.year, event: null };
      const legacy = await import("./bookkeeping-legacy-writes");
      const result =
        input.action === "lessons"
          ? await legacy.saveLessonsLearned(input.year, input.text)
          : input.action === "close"
            ? await legacy.closeYear(input.year)
            : await legacy.startPlanningNextYear(input.year);
      if (!result.success) throw new Error(result.error);
      // The legacy database has no canonical events, so there is no main event to report.
      const year = input.action === "rollover" ? input.year + 1 : input.year;
      const outcome: BookkeepingOperationResult = { success: true, year, event: null };
      return outcome;
    },
    async listYears() {
      const supabase = createServiceClient();
      const { data: years } = await supabase.from("camp_years").select("*").order("year", { ascending: false });
      const yearList = years ?? [];
      if (yearList.length === 0) return [];

      // Match the page: only count the years it displays (finalized years with a
      // successor are filtered out), so archived years don't add count queries.
      const yearSet = new Set(yearList.map((y) => y.year));
      const relevantYears = yearList.filter((y) => y.status !== "finalized" || !yearSet.has(y.year + 1));

      const stats = new Map<number, { members: number; dates: number }>();
      await Promise.all(
        relevantYears.map(async (year) => {
          const [members, dates] = await Promise.all([
            supabase.from("member_camp_years").select("id", { count: "exact", head: true }).eq("year", year.year),
            supabase.from("important_dates").select("id", { count: "exact", head: true }).eq("year", year.year),
          ]);
          stats.set(year.year, {
            members: members.error ? 0 : (members.count ?? 0),
            dates: dates.error ? 0 : (dates.count ?? 0),
          });
        }),
      );

      return yearList.map((year) => ({
        year: year.year,
        status: year.status as BookkeepingYearRow["status"],
        started_at: year.started_at,
        finalized_at: year.finalized_at,
        rolled_from_year: year.rolled_from_year,
        lessons_learned: year.lessons_learned,
        memberCount: stats.get(year.year)?.members ?? 0,
        dateCount: stats.get(year.year)?.dates ?? 0,
      }));
    },

    async getExportPreview(input) {
      const supabase = createServiceClient();
      let year = input?.year ?? null;
      if (year === null) {
        const { data } = await supabase.from("camp_years").select("year, status").order("year", { ascending: false });
        const operational = data?.find((row) => row.status === "planning" || row.status === "active");
        year = operational?.year ?? data?.[0]?.year ?? new Date().getFullYear();
      }
      const [members, menus, shelters] = await Promise.all([
        supabase.from("member_camp_years").select("id", { count: "exact", head: true }).eq("year", year),
        supabase.from("menu_items").select("id", { count: "exact", head: true }).eq("year", year),
        supabase.from("shelters").select("id", { count: "exact", head: true }).eq("year", year),
      ]);
      return {
        year,
        memberCount: members.count ?? 0,
        menuCount: menus.count ?? 0,
        shelterCount: shelters.count ?? 0,
      };
    },
  };
}

export function buildBookkeepingDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("bookkeeping"),
): BookkeepingDomain {
  return backend === "playaos" ? playaosBookkeeping(getClient) : legacyBookkeeping();
}
