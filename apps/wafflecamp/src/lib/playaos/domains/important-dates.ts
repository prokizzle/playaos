import type { ImportantDate as ApiImportantDate, PlayaOSClient } from "@playaos/api-client";

import { getConfiguredCampYear, getOperationalCampYear } from "@/lib/queries/camp-years";
import { buildEventPhaseDates, type EventPhaseDates, getEventPhaseDates } from "@/lib/queries/event-phases";
import { createClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";

/**
 * Normalized camp-date shape, identical across both backends so the page does
 * not branch on the flag.
 */
export interface ImportantDate {
  id: string;
  title: string;
  description: string | null;
  date: string;
  endDate: string | null;
  category: string | null;
}

export interface ImportantDatesDomain {
  getActiveYear(): Promise<number>;
  /**
   * The camp's configured active year, or null when none is configured. Unlike `getActiveYear`, never a
   * calendar fallback, so it is safe to scope event-scoped reads and writes on (ADR-132).
   */
  getConfiguredActiveYear(): Promise<number | null>;
  adminList(): Promise<
    Array<{
      id: string;
      title: string;
      description: string | null;
      date: string;
      end_date: string | null;
      category: string | null;
      notify_days_before: number[] | null;
      is_system: boolean | null;
    }>
  >;
  adminOperation: PlayaOSClient["importantDates"]["adminOperation"];
  getEventPhases(year: number): Promise<EventPhaseDates | null>;
  /** Visible camp dates, optionally pinned to a year. */
  list(input?: { year?: number }): Promise<ImportantDate[]>;
}

function fromApi(row: ApiImportantDate): ImportantDate {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? null,
    date: row.date,
    endDate: row.endDate ?? null,
    category: row.category ?? null,
  };
}

/** PlayaOS over REST: `GET /important-dates` (org-level read, PLA-1268). */
function playaosImportantDates(getClient: () => PlayaOSClient): ImportantDatesDomain {
  return {
    async getActiveYear() {
      return (await getClient().org.get()).activeCampYear;
    },
    async getConfiguredActiveYear() {
      const year = (await getClient().org.get()).configuredActiveCampYear;
      return typeof year === "number" && Number.isInteger(year) ? year : null;
    },
    adminOperation: (input, opts) => getClient().importantDates.adminOperation(input, opts),
    async adminList() {
      return (await getClient().importantDates.adminList()).map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        date: row.date,
        end_date: row.endDate,
        category: row.category,
        notify_days_before: row.notifyDaysBefore,
        is_system: row.isSystem,
      }));
    },
    async getEventPhases(year) {
      const rows = await getClient().importantDates.list({ year });
      const burnWeek = rows.find((row) => row.slug === "burn_week");
      return burnWeek?.endDate ? buildEventPhaseDates(burnWeek.date, burnWeek.endDate) : null;
    },
    async list(input) {
      const rows = await getClient().importantDates.list(input?.year ? { year: input.year } : undefined);
      return rows.map(fromApi);
    },
  };
}

/** Legacy: the existing Supabase `important_dates` read, moved behind the operation. */
function legacyImportantDates(): ImportantDatesDomain {
  return {
    async getActiveYear() {
      return getOperationalCampYear(await createClient());
    },
    async getConfiguredActiveYear() {
      return getConfiguredCampYear(await createClient());
    },
    async adminList() {
      const client = await createClient();
      const { data, error } = await client
        .from("important_dates")
        .select("id,title,description,date,end_date,category,notify_days_before,is_system")
        .eq("year", new Date().getFullYear())
        .order("date");
      if (error) throw error;
      return data ?? [];
    },
    async adminOperation(operation) {
      const legacy = await import("./important-dates-legacy-writes");
      if (operation.action === "delete") {
        const result = await legacy.deleteImportantDate(operation.id);
        if (!result.success) throw new Error(result.error);
      } else {
        const form = new FormData();
        const input = operation.input;
        form.set("title", input.title);
        form.set("description", input.description);
        form.set("date", input.date);
        form.set("end_date", input.endDate ?? "");
        form.set("category", input.category);
        form.set("notify_days", input.notifyDaysBefore.join(","));
        const result =
          operation.action === "create"
            ? await legacy.createImportantDate(form)
            : await legacy.updateImportantDate(operation.id, form);
        if (!result.success) throw new Error(result.error);
      }
      return { success: true };
    },
    async getEventPhases(year) {
      return getEventPhaseDates(await createClient(), year);
    },
    async list(input) {
      const supabase = await createClient();
      const base = supabase.from("important_dates").select("id, title, description, date, end_date, category");
      const filtered = input?.year ? base.eq("year", input.year) : base;
      const { data, error } = await filtered.order("date", { ascending: true });
      if (error) throw error;

      return (data ?? []).map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description ?? null,
        date: row.date,
        endDate: row.end_date ?? null,
        category: row.category ?? null,
      }));
    },
  };
}

export function buildImportantDatesDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("importantDates"),
): ImportantDatesDomain {
  return backend === "playaos" ? playaosImportantDates(getClient) : legacyImportantDates();
}
