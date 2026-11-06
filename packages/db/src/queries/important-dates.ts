import { and, asc, eq, isNull, or } from "drizzle-orm";

import { dbAdmin } from "../client";
import { importantDates } from "../schema/camp-years";
import { eventOrSharedYearRows } from "./event-scope-rows";

export interface ImportantDateRow {
  id: string;
  title: string;
  slug: string | null;
  description: string | null;
  date: string;
  endDate: string | null;
  category: string | null;
  year: number;
  eventId: string | null;
}

/**
 * Visible important dates for an org (PLA-1268), optionally pinned to a year or to one canonical
 * event (ADR-132). An `eventId` reads that event's dates plus `year`'s unscoped (annual and system)
 * dates; another event's dates never match, so same-year events stay apart. Hidden rows (`is_visible = false`) are excluded, but a NULL
 * `is_visible` is treated as visible — matching the dashboard feed and the member
 * `/important-dates` page.
 */
export async function listImportantDates(orgId: string, year?: number, eventId?: string): Promise<ImportantDateRow[]> {
  return dbAdmin
    .select({
      id: importantDates.id,
      title: importantDates.title,
      slug: importantDates.slug,
      description: importantDates.description,
      date: importantDates.date,
      endDate: importantDates.endDate,
      category: importantDates.category,
      year: importantDates.year,
      eventId: importantDates.eventId,
    })
    .from(importantDates)
    .where(
      and(
        eq(importantDates.orgId, orgId),
        ...(eventId !== undefined
          ? [eventOrSharedYearRows(importantDates, eventId, year)]
          : year !== undefined
            ? [eq(importantDates.year, year)]
            : []),
        or(eq(importantDates.isVisible, true), isNull(importantDates.isVisible)),
      ),
    )
    .orderBy(asc(importantDates.date));
}
