"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  decideEventParticipation,
  PARTICIPATION_DECISIONS,
} from "@playa-os/portal-data/members/event-participation-status";
import {
  archiveOrgEvent,
  createOrgEvent,
  type OrgEventRow,
  type OrgEventWriteContext,
  publishOrgEvent,
  updateOrgEvent,
} from "@playa-os/portal-data/org/event-writes";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { isAdminRole } from "@playa-os/shared";
import { z } from "zod";

import { resolveRenderedAdminEvent } from "@/lib/request-event-context";

import {
  type EventActionResult,
  type EventFormValues,
  type EventSummary,
  isEventId,
  parseEventFormInput,
  parseEventFormPatch,
} from "./event-form-input";

const decisionInput = z.object({
  participationId: z.string().uuid(),
  decision: z.enum(PARTICIPATION_DECISIONS),
});

/**
 * Confirm, waitlist or decline one participant of the event the roster was rendered for.
 * The rendered event is reauthorized with the admin's own role, so only an admin who may
 * manage events can decide, and a preference switched in another tab cannot redirect it.
 */
export async function decideParticipation(renderedEventId: string | null, participationId: string, decision: string) {
  return withErrorHandling(
    async () => {
      const context = await requireAdminContext();
      const parsed = decisionInput.safeParse({ participationId, decision });
      if (!parsed.success) throw new ValidationError("Choose confirm, waitlist or decline for a participant.");

      const event = await resolveRenderedAdminEvent(
        { orgId: context.orgId, profileId: context.profileId, role: context.role },
        renderedEventId,
        "manage",
      );
      if (!event) throw new ValidationError("Select an event before deciding participation.");

      const result = await decideEventParticipation({
        orgId: context.orgId,
        eventId: event.id,
        participationId: parsed.data.participationId,
        decision: parsed.data.decision,
        editorProfileId: context.profileId,
      });

      invalidate.eventParticipation();
      invalidate.eventDashboard(event.id);
      invalidate.adminMemberDetail(result.profileId);
      return result;
    },
    { action: "decideParticipation" },
  );
}

/**
 * Create a draft event. Its status, publication and participants are set later, never here.
 * The input is typed like the form's submission; the schema rejects any missing field.
 */
export async function createEventAction(values: Partial<EventFormValues>): Promise<EventActionResult<EventSummary>> {
  return runEventWrite("createEvent", async (ctx) => toSummary(await createOrgEvent(ctx, parseEventFormInput(values))));
}

/**
 * Edit an event's configuration. A published event's form omits its locked slug, dates and
 * timezone; the writer still refuses a change to them, and any edit to an archived event.
 */
export async function updateEventAction(
  eventId: string,
  values: Partial<EventFormValues>,
): Promise<EventActionResult<EventSummary>> {
  return runEventWrite("updateEvent", async (ctx) => {
    const id = requireEventId(eventId);
    return toSummary(await updateOrgEvent(ctx, id, parseEventFormPatch(values)));
  });
}

/** Publish a draft event, making it visible to members. Needs dates and a timezone. */
export async function publishEventAction(eventId: string): Promise<EventActionResult<EventSummary>> {
  return runEventWrite("publishEvent", async (ctx) => toSummary(await publishOrgEvent(ctx, requireEventId(eventId))));
}

/** Archive a draft or published event. Archived events are read-only and cannot be reopened. */
export async function archiveEventAction(eventId: string): Promise<EventActionResult<EventSummary>> {
  return runEventWrite("archiveEvent", async (ctx) => toSummary(await archiveOrgEvent(ctx, requireEventId(eventId))));
}

/**
 * Authorize an org admin, run one event write, then invalidate the event pages. Managing an
 * event is an org admin grant: scoped finance/scholarship admins reach the workspace read-only.
 * A field-level ValidationError keeps its field messages so the form can show them in place.
 */
async function runEventWrite<T>(
  action: string,
  write: (ctx: OrgEventWriteContext) => Promise<T>,
): Promise<EventActionResult<T>> {
  let fields: Record<string, string> | undefined;
  const result = await withErrorHandling(
    async () => {
      const context = await requireAdminContext();
      if (!isAdminRole(context.role)) throw new ForbiddenError("Only camp admins can manage events.");
      try {
        const data = await write({ orgId: context.orgId, actorProfileId: context.profileId });
        invalidate.events();
        return data;
      } catch (error) {
        if (error instanceof ValidationError) fields = error.fields;
        throw error;
      }
    },
    { action },
  );
  return result.success || !fields ? result : { ...result, fields };
}

function requireEventId(eventId: unknown): string {
  if (!isEventId(eventId)) throw new NotFoundError("Event");
  return eventId;
}

function toSummary(row: OrgEventRow): EventSummary {
  return { id: row.id, status: row.status };
}
