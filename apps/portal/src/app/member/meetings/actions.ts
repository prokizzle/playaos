"use server";

import { dbAdmin } from "@playa-os/db/client";
import { meetings } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { EVENTS, track } from "@playa-os/portal-data/analytics";
import { cancelMeetingRsvp, MeetingRsvpNotParticipantError, setMeetingRsvp } from "@playa-os/portal-data/meetings/rsvp";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ForbiddenError, NotFoundError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

import { meetingScopeCondition } from "./meeting-scope";

/**
 * Re-authorize the scope the page rendered (ADR-132) and confirm the meeting is an active meeting
 * of this org inside it. A meeting outside the scope is reported as missing, not forbidden, so a
 * forged id reveals nothing about other events.
 */
async function requireScopedMeeting(scopeToken: string, meetingId: string) {
  const { orgId, profileId, role } = await requireOrgContext();
  const scope = await resolveRenderedEventScope(
    { orgId, profileId, role },
    scopeToken,
    "mutate_own",
    // Explicit write access: the guard must prove these never open an archived event (ADR-132).
    { ...MEMBER_EVENT_OPTIONS, access: "write" },
  );
  const [meeting] = await dbAdmin
    .select({ id: meetings.id })
    .from(meetings)
    .where(
      and(
        eq(meetings.id, meetingId),
        eq(meetings.orgId, orgId),
        eq(meetings.isActive, true),
        meetingScopeCondition(orgId, scope),
      ),
    )
    .limit(1);
  if (!meeting) throw new NotFoundError("Meeting");
  return { orgId, profileId };
}

export async function rsvpToMeeting(scopeToken: string, meetingId: string, dateOptionId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireScopedMeeting(scopeToken, meetingId);

      let saved: boolean;
      try {
        // requireScopedMeeting already confined the meeting to the rendered scope, whose resolver
        // applies draft visibility (ADR-128), so the domain need not hide drafts again.
        saved = await setMeetingRsvp({ db: dbAdmin, orgId, profileId, meetingId, dateOptionId, hideDrafts: false });
      } catch (error) {
        if (error instanceof MeetingRsvpNotParticipantError) throw new ForbiddenError(error.message);
        throw error;
      }
      if (!saved) throw new NotFoundError("Meeting date option");

      invalidate.memberMeetings();
      invalidate.adminMeetings();
      track(profileId, EVENTS.MEETING_RSVP_CREATED, { meetingId, dateOptionId });
    },
    { action: "rsvpToMeeting" },
  );
}

export async function cancelRsvp(scopeToken: string, meetingId: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId } = await requireScopedMeeting(scopeToken, meetingId);

      // As in rsvpToMeeting: the rendered-scope check already applied draft visibility.
      await cancelMeetingRsvp({ db: dbAdmin, orgId, profileId, meetingId, hideDrafts: false });

      invalidate.memberMeetings();
      invalidate.adminMeetings();
      track(profileId, EVENTS.MEETING_RSVP_CANCELLED, { meetingId });
    },
    { action: "cancelRsvp" },
  );
}
