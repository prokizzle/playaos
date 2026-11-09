import { dbAdmin } from "@playa-os/db/client";
import { events } from "@playa-os/db/schema";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { and, eq } from "drizzle-orm";

import { loadEventComparisonYear } from "../members/event-requirement-status";
import type { ResolvedReadScope } from "../org/resolved-read-scope";

/** The document fields that place it in a scope. */
export interface ScopedDocument {
  eventId?: string | null;
  year?: number | null;
}

export const DOCUMENT_SCOPE_MISSING = "This document has no event or year; set one before rendering it";

/**
 * The scope a document's waiver placeholders render in (ADR-132, playa-0i3qp.11.4.8): its event
 * when it has one, else its year. An event document without a stamped year takes the event's
 * comparison year (legacy provenance, else start year). A document with neither has no year to
 * show, so it is refused rather than given the active camp year.
 */
export async function documentWaiverScope(orgId: string, document: ScopedDocument): Promise<ResolvedReadScope> {
  if (document.eventId) {
    const year = document.year ?? (await eventYear(orgId, document.eventId));
    if (year === null) throw new ValidationError(DOCUMENT_SCOPE_MISSING);
    return { kind: "event", eventId: document.eventId, year };
  }
  if (document.year != null) return { kind: "annual", year: document.year };
  throw new ValidationError(DOCUMENT_SCOPE_MISSING);
}

async function eventYear(orgId: string, eventId: string): Promise<number | null> {
  const event = await dbAdmin.query.events.findFirst({
    where: and(eq(events.orgId, orgId), eq(events.id, eventId)),
    columns: { startDate: true },
  });
  if (!event) return null;
  return loadEventComparisonYear(orgId, eventId, event.startDate);
}
