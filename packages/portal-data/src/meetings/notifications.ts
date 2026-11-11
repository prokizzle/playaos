import { annualRows } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { applications, eventParticipations, memberCampYears, organizations, profiles } from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, eq, inArray } from "drizzle-orm";

import { sendBulkEmails } from "../email/client";
import { MeetingInvitationEmail } from "../email/templates/meeting-invitation";
import type { CreateMeetingDateOption, MeetingTargetGroup } from "./write";

export interface MeetingInvitationInput {
  id: string;
  year: number;
  /** The meeting's canonical event. When set, the audience is that event's participants (ADR-132). */
  eventId?: string | null;
  title: string;
  description: string | null;
  isMandatory: boolean;
  targetGroup: MeetingTargetGroup;
  dateOptions: CreateMeetingDateOption[];
}

/** Called after meeting creation commits; failures must never trigger a duplicate create. */
export async function sendMeetingInvitations(orgId: string, meeting: MeetingInvitationInput): Promise<void> {
  try {
    const org = await dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
    if (!org) throw new Error("Camp not found");
    const origin = org.customDomain && org.customDomainVerifiedAt ? `https://${org.customDomain}` : orgOrigin(org.slug);
    const filters = [eq(profiles.orgId, orgId)];
    const eventId = meeting.eventId ?? undefined;
    // An event meeting invites only that event's participants, whatever the target group: only they
    // can RSVP to it (ADR-132). Admins outside the event are not invited.
    if (eventId) {
      filters.push(
        inArray(
          profiles.id,
          dbAdmin
            .select({ id: eventParticipations.profileId })
            .from(eventParticipations)
            .where(
              and(
                eq(eventParticipations.orgId, orgId),
                eq(eventParticipations.eventId, eventId),
                inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
              ),
            ),
        ),
      );
    }
    if (meeting.targetGroup === "admins") {
      filters.push(inArray(profiles.role, ["admin", "super_admin"]));
    } else {
      if (!eventId) {
        filters.push(
          inArray(
            profiles.id,
            dbAdmin
              .select({ id: memberCampYears.userId })
              .from(memberCampYears)
              .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, meeting.year))),
          ),
        );
      }
      if (meeting.targetGroup === "virgin_burners") {
        filters.push(
          inArray(
            profiles.id,
            dbAdmin
              .select({ id: applications.userId })
              .from(applications)
              .where(
                and(
                  eq(applications.orgId, orgId),
                  eventId ? eq(applications.eventId, eventId) : annualRows(applications, meeting.year),
                  eq(applications.status, "approved"),
                  eq(applications.burningManBefore, false),
                ),
              ),
          ),
        );
      }
    }
    const recipients = await dbAdmin
      .select({ id: profiles.id, email: profiles.email, firstName: profiles.firstName, name: profiles.name })
      .from(profiles)
      .where(and(...filters));
    const emails = recipients
      .filter((recipient): recipient is typeof recipient & { email: string } => Boolean(recipient.email))
      .map((recipient) => ({
        to: recipient.email,
        memberId: recipient.id,
        subject: `${meeting.isMandatory ? "[Required] " : ""}New meeting: ${meeting.title}`,
        react: MeetingInvitationEmail({
          firstName: recipient.firstName || recipient.name?.split(" ")[0] || "Member",
          meetingTitle: meeting.title,
          meetingDescription: meeting.description ?? undefined,
          isMandatory: meeting.isMandatory,
          rsvpUrl: `${origin}/member/meetings`,
          dateOptions: meeting.dateOptions.map((option) => ({
            starts_at: option.startsAt,
            ends_at: option.endsAt ?? undefined,
            location: option.location ?? undefined,
          })),
        }),
      }));
    if (emails.length === 0) return;
    const result = await sendBulkEmails(emails, "meeting_invitation", orgId);
    if (result.failed > 0)
      logError(new Error("Some meeting invitations failed"), {
        action: "sendMeetingInvitations",
        extra: { orgId, meetingId: meeting.id, failed: result.failed, total: result.total },
      });
  } catch (error) {
    logError(error, { action: "sendMeetingInvitations", extra: { orgId, meetingId: meeting.id } });
  }
}
