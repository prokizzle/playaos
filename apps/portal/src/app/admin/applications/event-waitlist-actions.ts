"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { waitlistApplicantForEvent } from "@playa-os/portal-data/applications/event-waitlist";
import { invalidate } from "@playa-os/portal-infra/cache";
import { withErrorHandling } from "@playa-os/portal-infra/errors";

/**
 * Put an event application's applicant on the event waitlist (playa-0i3qp.11.59), the action an
 * EVENT_FULL approval offers. The application itself stays undecided, so it can be approved once a
 * seat frees.
 */
export async function addApplicantToEventWaitlist(applicationId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, userId } = await requireAdminContext();
      const result = await waitlistApplicantForEvent({ orgId, applicationId, editorProfileId: userId });
      invalidate.adminApplications();
      invalidate.adminApplicationDetail(applicationId);
      return result;
    },
    { action: "addApplicantToEventWaitlist", extra: { applicationId } },
  );
}
