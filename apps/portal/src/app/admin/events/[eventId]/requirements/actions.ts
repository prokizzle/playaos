"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  createEventRequirement,
  createEventRequirementSchema,
  updateEventRequirement,
  updateEventRequirementSchema,
} from "@playa-os/portal-data/org/event-requirement-writes";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { z } from "zod";

import { resolveRenderedAdminEvent } from "@/lib/request-event-context";

/*
 * Organizer writes for one event's preparation checklist (playa-0i3qp.4). Only an admin who may
 * manage the event can call them: the event id is reauthorized with the admin's own role, and the
 * org always comes from the session.
 */

const idSchema = z.string().uuid();

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the checklist item and try again.";
}

async function requireManagedEvent(eventId: string) {
  const context = await requireAdminContext();
  if (!idSchema.safeParse(eventId).success) throw new ValidationError("Choose an event.");
  const event = await resolveRenderedAdminEvent(
    { orgId: context.orgId, profileId: context.profileId, role: context.role },
    eventId,
    "manage",
  );
  if (!event) throw new ValidationError("Choose an event.");
  return { context, event };
}

/** Add a self-attested item to the end of the event's checklist. */
export async function createEventRequirementAction(eventId: string, input: unknown) {
  return withErrorHandling(
    async () => {
      const { context, event } = await requireManagedEvent(eventId);
      const parsed = createEventRequirementSchema.safeParse(input);
      if (!parsed.success) throw new ValidationError(firstIssue(parsed.error));

      const row = await createEventRequirement(
        { orgId: context.orgId, actorProfileId: context.profileId },
        event.id,
        parsed.data,
      );
      invalidate.eventChecklist(event.id);
      return { id: row.id };
    },
    { action: "createEventRequirement" },
  );
}

/**
 * Edit an item's title, description or required flag. The version changes only when the
 * organizer asks everyone to re-acknowledge it.
 */
export async function updateEventRequirementAction(eventId: string, requirementId: string, input: unknown) {
  return withErrorHandling(
    async () => {
      const { context, event } = await requireManagedEvent(eventId);
      if (!idSchema.safeParse(requirementId).success) throw new ValidationError("Choose a checklist item.");
      const parsed = updateEventRequirementSchema.safeParse(input);
      if (!parsed.success) throw new ValidationError(firstIssue(parsed.error));

      const row = await updateEventRequirement(
        { orgId: context.orgId, actorProfileId: context.profileId },
        event.id,
        requirementId,
        parsed.data,
      );
      invalidate.eventChecklist(event.id);
      return { id: row.id, templateVersion: row.templateVersion };
    },
    { action: "updateEventRequirement" },
  );
}
