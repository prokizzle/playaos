"use server";

import { dbAdmin } from "@playa-os/db/client";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { resolveEventContextSelection } from "@playa-os/portal-auth/event-context";
import { cancelShiftSignup as cancelSharedShiftSignup } from "@playa-os/portal-data/shifts/signup";
import { signUpMemberForShift } from "@playa-os/portal-data/shifts/signup-guards";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";

/** Member self-signup for a published shift. Every guard lives in the shared
 *  `signUpMemberForShift` (PLA-979) — self-signup is simply the case where the actor
 *  and the target are the same member. */
export async function signUpForShift(eventId: string, shiftId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireOrgContext();
      const event = await resolveEventContextSelection(
        { orgId, profileId, role },
        { eventId, source: "url" },
        "mutate_own",
      );
      if (event?.status !== "published" || !event.timezone) throw new NotFoundError("Event");
      await signUpMemberForShift({
        orgId,
        targetProfileId: profileId,
        actorProfileId: profileId,
        shiftId,
        eventId: event.id,
        timeZone: event.timezone,
      });
      invalidate.memberShifts();
      invalidate.eventDashboard(event.id);
    },
    { action: "signUpForShift" },
  );
}

/** Cancel the member's own signup (scoped to the caller — cannot cancel another member's signup). */
export async function cancelShiftSignup(eventId: string, signupId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireOrgContext();
      const event = await resolveEventContextSelection(
        { orgId, profileId, role },
        { eventId, source: "url" },
        "mutate_own",
      );
      if (event?.status !== "published" || !event.timezone) throw new NotFoundError("Event");

      const result = await cancelSharedShiftSignup({
        db: dbAdmin,
        orgId,
        userId: profileId,
        eventId: event.id,
        timeZone: event.timezone,
        signupId,
        allowPastCancellation: true,
        nullCapacity: null,
      });
      if (!result.ok) {
        if (result.code === "signup_not_found" || result.code === "not_your_signup") throw new NotFoundError("Signup");
        throw new Error(result.error);
      }

      invalidate.memberShifts();
      invalidate.eventDashboard(event.id);
    },
    { action: "cancelShiftSignup" },
  );
}
