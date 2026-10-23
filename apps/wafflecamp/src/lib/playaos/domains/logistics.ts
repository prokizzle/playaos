import type {
  DailyHeadcount as ApiHeadcount,
  RvAmperageTotal as ApiRv,
  ShelterTypeDistribution as ApiShelterType,
  TshirtSizeTotal as ApiTshirt,
  PlayaOSClient,
} from "@playaos/api-client";

import { getHeadcountYear, listAttendeesMissingTravelDates } from "@/lib/queries/travel-dates";
import { createServiceClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";

/**
 * Logistics dashboard rows. The `/admin/logistics` page already consumes the
 * legacy snake_case view shapes, so the facade's normalized shape matches them
 * — the swap must not rewrite the page (PLA-1189).
 */
export interface LogisticsBuildWeekRow {
  sap_count: number | null;
  confirmed_build_week: number | null;
}

export interface LogisticsStrikeCrewRow {
  strike_crew_count: number | null;
}

export interface LogisticsHeadcountRow {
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

export interface LogisticsRvAmperageRow {
  org_id: string | null;
  amperage: string | null;
  rv_count: number | null;
  total_length_ft: number | null;
}

export interface LogisticsShelterTypeRow {
  org_id: string | null;
  shelter_type: string | null;
  shelter_count: number | null;
  total_capacity: number | null;
  current_occupants: number | null;
}

export interface LogisticsTshirtSizeRow {
  org_id: string | null;
  size: string | null;
  count: number | null;
}

export interface LogisticsDashboard {
  buildWeek: LogisticsBuildWeekRow | null;
  strikeCrew: LogisticsStrikeCrewRow | null;
  /** `undefined` when the count couldn't be read (the page renders "—"). */
  unsureDateCount: number | undefined;
  dailyHeadcount: LogisticsHeadcountRow[];
  rvAmperage: LogisticsRvAmperageRow[];
  shelterTypes: LogisticsShelterTypeRow[];
  tshirtSizes: LogisticsTshirtSizeRow[];
}

export interface LogisticsDomain {
  /** The logistics dashboard: summary tiles + daily census + area breakdowns. */
  getDashboard(input: { year: number }): Promise<LogisticsDashboard>;
}

const PAGE_LIMIT = 100;
const MAX_PAGES = 20;

function fromApiHeadcount(row: ApiHeadcount): LogisticsHeadcountRow {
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

function fromApiRv(row: ApiRv): LogisticsRvAmperageRow {
  return { org_id: row.orgId, amperage: row.amperage, rv_count: row.rvCount, total_length_ft: row.totalLengthFt };
}

function fromApiShelterType(row: ApiShelterType): LogisticsShelterTypeRow {
  return {
    org_id: row.orgId,
    shelter_type: row.shelterType,
    shelter_count: row.shelterCount,
    total_capacity: row.totalCapacity,
    current_occupants: row.currentOccupants,
  };
}

function fromApiTshirt(row: ApiTshirt): LogisticsTshirtSizeRow {
  return { org_id: row.orgId, size: row.size, count: row.count };
}

/** PlayaOS over REST: `/logistics/{summary,headcount,breakdowns}` (PLA-1342). */
function playaosLogistics(getClient: () => PlayaOSClient): LogisticsDomain {
  return {
    async getDashboard({ year }) {
      const client = getClient();
      const [summary, headcountRows, breakdowns] = await Promise.all([
        client.logistics.summary({ year }),
        fetchHeadcount(client),
        client.logistics.breakdowns(),
      ]);

      return {
        buildWeek: { sap_count: summary.buildWeekCount, confirmed_build_week: summary.confirmedBuildWeek },
        strikeCrew: { strike_crew_count: summary.strikeCrewCount },
        unsureDateCount: summary.unsureDateCount,
        dailyHeadcount: headcountRows.map(fromApiHeadcount),
        rvAmperage: breakdowns.rvAmperage.map(fromApiRv),
        shelterTypes: breakdowns.shelterTypes.map(fromApiShelterType),
        tshirtSizes: breakdowns.tshirtSizes.map(fromApiTshirt),
      };
    },
  };
}

async function fetchHeadcount(client: PlayaOSClient): Promise<ApiHeadcount[]> {
  const rows: ApiHeadcount[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await client.logistics.headcount({ limit: PAGE_LIMIT, cursor });
    rows.push(...result.data);
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return rows;
}

/** Legacy: the page's Supabase reads, moved behind the operation. */
function legacyLogistics(): LogisticsDomain {
  return {
    // The legacy views are not year-scoped and never were (pre-#634 page read
    // them unfiltered); the unsure-dates roster keeps its calendar-year
    // `getHeadcountYear()` so legacy output is unchanged. `year` only scopes
    // the playaos path.
    async getDashboard() {
      const supabase = createServiceClient();

      const [
        { data: dailyHeadcount },
        { data: rvAmperage },
        { data: shelterTypes },
        { data: buildWeek },
        { data: strikeCrew },
        { data: tshirtSizes },
        unsureDates,
      ] = await Promise.all([
        supabase.from("daily_headcount").select("*").order("date_value"),
        supabase.from("rv_amperage_totals").select("*"),
        supabase.from("shelter_type_distribution").select("*"),
        supabase.from("build_week_headcount").select("*").single(),
        supabase.from("strike_crew_headcount").select("*").single(),
        supabase.from("tshirt_size_totals").select("*"),
        listAttendeesMissingTravelDates(supabase, getHeadcountYear()),
      ]);

      return {
        buildWeek: (buildWeek as LogisticsBuildWeekRow | null) ?? null,
        strikeCrew: (strikeCrew as LogisticsStrikeCrewRow | null) ?? null,
        unsureDateCount: unsureDates.members?.length,
        dailyHeadcount: (dailyHeadcount as LogisticsHeadcountRow[] | null) ?? [],
        rvAmperage: (rvAmperage as LogisticsRvAmperageRow[] | null) ?? [],
        shelterTypes: (shelterTypes as LogisticsShelterTypeRow[] | null) ?? [],
        tshirtSizes: (tshirtSizes as LogisticsTshirtSizeRow[] | null) ?? [],
      };
    },
  };
}

export function buildLogisticsDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("logistics"),
): LogisticsDomain {
  return backend === "playaos" ? playaosLogistics(getClient) : legacyLogistics();
}
