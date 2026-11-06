"use server";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { completeEventChecklistItem } from "@playa-os/portal-data/members/event-checklist";
import { cancelEventRegistration, registerForEvent } from "@playa-os/portal-data/members/event-registration";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { z } from "zod";

/*
 * Volunteer registration and preparation-checklist writes (playa-0i3qp.4). The org and profile
 * always come from the signed-in session; the only ids a caller supplies are the event and the
 * checklist item, and the data layer scopes both to that org and profile.
 */

const eventInput = z.object({ eventId: z.string().uuid() });
const checklistInput = z.object({
  eventId: z.string().uuid(),
  requirementId: z.string().uuid(),
  requirementVersion: z.number().int().positive(),
});

function parseEventId(eventId: unknown): string {
  const parsed = eventInput.safeParse({ eventId });
  if (!parsed.success) throw new ValidationError("Choose an event.");
  return parsed.data.eventId;
}

function afterRegistrationAction(eventId: string): void {
  invalidate.eventParticipation();
  invalidate.eventChecklist(eventId);
}

/** Register, or re-register after cancelling. A duplicate submission returns the current status. */
export async function registerForEventAction(eventId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireOrgContext();
      const id = parseEventId(eventId);
      const result = await registerForEvent({ orgId, profileId, eventId: id });
      // Even a no-op: another tab may have changed the registration, so the page must re-read it.
      afterRegistrationAction(id);
      return { status: result.status, changed: result.changed };
    },
    { action: "registerForEvent" },
  );
}

/** Cancel the caller's registration. The registration and its checklist history are kept. */
export async function cancelEventRegistrationAction(eventId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireOrgContext();
      const id = parseEventId(eventId);
      const result = await cancelEventRegistration({ orgId, profileId, eventId: id });
      // Even a no-op: another tab may have changed the registration, so the page must re-read it.
      afterRegistrationAction(id);
      return { status: result.status, changed: result.changed };
    },
    { action: "cancelEventRegistration" },
  );
}

/** Self-attest one preparation checklist item at the version the volunteer saw. */
export async function completeChecklistItemAction(eventId: string, requirementId: string, requirementVersion: number) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireOrgContext();
      const parsed = checklistInput.safeParse({ eventId, requirementId, requirementVersion });
      if (!parsed.success) throw new ValidationError("Choose a checklist item.");
      await completeEventChecklistItem({ orgId, profileId, ...parsed.data });
      invalidate.eventChecklist(parsed.data.eventId);
    },
    { action: "completeChecklistItem" },
  );
}
