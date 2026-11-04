"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import {
  decideEventParticipation,
  PARTICIPATION_DECISIONS,
} from "@playa-os/portal-data/members/event-participation-status";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { z } from "zod";

import { resolveRenderedAdminEvent } from "@/lib/request-event-context";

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
      invalidate.adminMemberDetail(result.profileId);
      return result;
    },
    { action: "decideParticipation" },
  );
}
