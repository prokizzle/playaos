import { and, asc, eq, isNull, or } from "drizzle-orm";

import { dbAdmin } from "../client";
import { importantDates } from "../schema/camp-years";
import { type ImportantDatesScope, importantDatesScopeCondition } from "./important-dates-scope";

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
 * Visible important dates for an org (PLA-1268), optionally narrowed to one scope by
 * `importantDatesScopeCondition` (ADR-132, playa-0i3qp.11.19): an event's own dates plus legacy
 * event-less dates of its camp-year provenance year, or an annual year's event-less dates. With no
 * scope, every visible date. Hidden rows (`is_visible = false`) are excluded, but a NULL
 * `is_visible` is treated as visible — matching the dashboard feed and the member
 * `/important-dates` page.
 */
export async function listImportantDates(orgId: string, scope?: ImportantDatesScope): Promise<ImportantDateRow[]> {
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
        ...(scope ? [importantDatesScopeCondition(orgId, scope)] : []),
        or(eq(importantDates.isVisible, true), isNull(importantDates.isVisible)),
      ),
    )
    .orderBy(asc(importantDates.date));
}
