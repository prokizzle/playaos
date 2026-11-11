import {
  type ApplicantScopeResolution,
  resolveApplicationScope,
  restrictApplicationScopeForApplicant,
} from "@playa-os/portal-data/applications/application-scope";
import type { Context } from "hono";
import { z } from "zod";

import { configuredCampYear } from "../../lib/event-scope";

/** The year and event (or annual, `eventId` null) an applicant-facing embed read answers for. */
export interface ApplicantReadScope {
  year: number;
  eventId: string | null;
}

const EventIdParam = z.string().uuid().optional();

/**
 * The scope the application form reads its commitments and waiver for (ADR-128, ADR-132): the
 * configured camp year, narrowed by an optional `event_id` query param, resolved as the application
 * submit resolves it, so the form never shows definitions for a scope it cannot submit to. Never the
 * server clock. The year is always the configured one; there is no `year` param. An absent `event_id`
 * means "the year's event or annual"; an empty `?event_id=` is a malformed id (400). Read access: a
 * draft event is 404 and an archived event resolves like a published one, so a read never returns
 * 403 `event_read_only` (that outcome is the submit's, `access: "write"`).
 */
export async function resolveApplicantReadScope(
  c: Context,
  orgId: string,
): Promise<{ scope: ApplicantReadScope } | { response: Response }> {
  const eventId = EventIdParam.safeParse(c.req.query("event_id"));
  if (!eventId.success) {
    return { response: c.json({ error: "event_id must be a UUID", code: "invalid_event_id" }, 400) };
  }
  const year = await configuredCampYear(orgId);
  if (year === null) {
    return {
      response: c.json({ error: "No camp year is configured for this camp", code: "camp_year_unavailable" }, 503),
    };
  }
  const resolution = restrictApplicationScopeForApplicant(
    await resolveApplicationScope(orgId, { year, eventId: eventId.data }),
    "read",
  );
  if (resolution.status === "resolved") return { scope: { year: resolution.year, eventId: resolution.eventId } };
  return { response: applicantScopeErrorResponse(c, resolution) };
}

/**
 * The response for a scope an applicant cannot use: 409 EVENT_REQUIRED, 404, or 403 read-only. The
 * 403 arises only for writes (the application submit); `"read"` resolutions never produce it.
 */
export function applicantScopeErrorResponse(
  c: Context,
  resolution: Exclude<ApplicantScopeResolution, { status: "resolved" }>,
): Response {
  if (resolution.status === "event_required") {
    return c.json(
      {
        error: "This camp has several events this year; send event_id",
        code: "EVENT_REQUIRED",
        details: {
          year: resolution.year,
          candidates: resolution.candidates.map(({ id, name, slug, startDate, endDate }) => ({
            id,
            name,
            slug,
            startDate,
            endDate,
          })),
        },
      },
      409,
    );
  }
  if (resolution.status === "event_not_found") {
    return c.json({ error: "Event not found", code: "event_not_found" }, 404);
  }
  return c.json({ error: "This event is archived and no longer accepts applications", code: "event_read_only" }, 403);
}
