import { dbAdmin } from "@playa-os/db/client";
import {
  campParticipationDetails,
  campYears,
  documentSignatures,
  documents,
  eventParticipations,
  events,
  memberCampYears,
  organizations,
  profiles,
  shelterAssignments,
  shelters,
} from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import { Link, Text } from "react-email";

import { listBikeInterestForEvent } from "../dustjunkie/interest";
import { sendEmail } from "../email/client";
import { BaseTemplate, styles } from "../email/templates/base-template";
import { parseWaiverContent } from "../waivers/types";
import { AdminBikeError } from "./admin-bike-error";

async function campOrigin(orgId: string) {
  const org = await dbAdmin.query.organizations.findFirst({ where: eq(organizations.id, orgId) });
  if (!org) throw new AdminBikeError("not_found", "Camp not found");
  return org.customDomain && org.customDomainVerifiedAt ? `https://${org.customDomain}` : orgOrigin(org.slug);
}
/**
 * The nudge links with its scope so the answer page reads and saves the event (or annual year) the
 * nudge was sent for, not the configured year's default (ADR-132).
 */
function bikeInterestPath(scope: BikeNudgeScope) {
  // An event's link also carries its resolved year: an unmapped, undated event has no year of its own.
  const query: Record<string, string> =
    scope.eventId === null ? { year: String(scope.year) } : { eventId: scope.eventId, year: String(scope.year) };
  return `/member/bike-interest?${new URLSearchParams(query).toString()}`;
}

function BikeEmail({ firstName, href, booking }: { firstName: string; href: string; booking: boolean }) {
  const subject = booking ? "Book your camp bike" : "Will you want a camp bike?";
  return (
    <BaseTemplate preview={subject}>
      <Text style={styles.heading}>{booking ? "Ready to book your camp bike?" : subject}</Text>
      <Text style={styles.paragraph}>Hey {firstName},</Text>
      <Text style={styles.paragraph}>
        {booking
          ? "You told us you want a bike this year — here's the link to reserve one. You'll pick your bike, accept DustJunkie's rental agreement, and they'll follow up to confirm availability and collect your rental + refundable deposit."
          : "We're planning the bike fleet for this year. Could you take 10 seconds to tell us whether you'll want a camp bike at the burn?"}
      </Text>
      <Link href={href} style={styles.button}>
        {booking ? "Book your bike" : "Tell us about bikes"}
      </Link>
      <Text style={styles.paragraph}>{booking ? "See you on playa!" : "Thanks!"}</Text>
    </BaseTemplate>
  );
}
export async function sendBikeBookingLink(orgId: string, memberId: string) {
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.orgId, orgId), eq(profiles.id, memberId)),
  });
  if (!profile) throw new AdminBikeError("not_found", "Member profile not found");
  if (!profile.email) throw new AdminBikeError("validation", "That member has no email address on file.");
  const origin = await campOrigin(orgId);
  const result = await sendEmail({
    orgId,
    memberId,
    to: profile.email,
    subject: "Book your camp bike",
    emailType: "member_logistics_notification",
    react: <BikeEmail firstName={profile.firstName?.trim() || "there"} href={`${origin}/member/bikes`} booking />,
  });
  if (!result.success) throw new AdminBikeError("delivery", "Couldn't send the booking link. Try again.");
}

/** The nudge's scope (ADR-132): one event of its camp year, or the annual year (`eventId` null). */
export interface BikeNudgeScope {
  eventId: string | null;
  year: number;
}

interface NudgeCandidate {
  member: typeof profiles.$inferSelect;
  shelterWizardDone: boolean | null;
}

interface NudgeSources {
  candidates: NudgeCandidate[];
  sheltered: Set<string>;
  required: (typeof documents.$inferSelect)[];
  signatures: { userId: string | null; documentId: string }[];
}

const requiredDocument = (orgId: string) =>
  and(
    eq(documents.orgId, orgId),
    eq(documents.isActive, true),
    isNotNull(documents.publishedAt),
    eq(documents.documentType, "required"),
  );

/** Annual: the year's `member_camp_years` answers, its event-less shelters and documents. */
async function annualSources(orgId: string, year: number): Promise<Omit<NudgeSources, "signatures">> {
  const camp = await dbAdmin.query.campYears.findFirst({
    where: and(eq(campYears.orgId, orgId), eq(campYears.year, year)),
  });
  if (!camp) throw new AdminBikeError("validation", `Camp year ${year} not found`);
  const [candidates, confirmed, required] = await Promise.all([
    dbAdmin
      .select({ member: profiles, shelterWizardDone: memberCampYears.shelterWizardDone })
      .from(memberCampYears)
      .innerJoin(profiles, and(eq(profiles.id, memberCampYears.userId), eq(profiles.orgId, orgId)))
      .where(
        and(
          eq(memberCampYears.orgId, orgId),
          eq(memberCampYears.year, camp.year),
          isNull(memberCampYears.wantsBikeRental),
          isNotNull(memberCampYears.attendanceResponse),
          ne(memberCampYears.attendanceResponse, "not_attending"),
          isNotNull(memberCampYears.transportMode),
          eq(profiles.onboardingPasswordDone, true),
        ),
      ),
    dbAdmin
      .select({ userId: shelterAssignments.userId })
      .from(shelterAssignments)
      .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId)))
      .where(
        and(
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.status, "confirmed"),
          eq(shelters.year, camp.year),
          isNull(shelters.eventId),
        ),
      ),
    dbAdmin.query.documents.findMany({
      where: and(requiredDocument(orgId), eq(documents.year, camp.year), isNull(documents.eventId)),
    }),
  ]);
  return { candidates, sheltered: new Set(confirmed.map((row) => row.userId)), required };
}

/**
 * Event: the event's member-visible participations that answered attendance (not `not_attending`)
 * and have a transport mode on their camp details, with no bike answer for the event. The answer
 * comes from `listBikeInterestForEvent`, the admin list's rule (main-event fallback included).
 * Shelters are the event's; documents are the event's plus the year's event-less ones, signed for
 * this event or by a legacy unattributed signature.
 */
async function eventSources(orgId: string, eventId: string, year: number): Promise<Omit<NudgeSources, "signatures">> {
  const event = await dbAdmin.query.events.findFirst({ where: and(eq(events.orgId, orgId), eq(events.id, eventId)) });
  if (!event) throw new AdminBikeError("not_found", "Event not found");
  // A draft is admin-only (ADR-128): its participants cannot open it, so the nudge's link would 404.
  if (event.status === "draft") {
    throw new AdminBikeError("validation", "Publish the event before nudging its participants", "EVENT_DRAFT");
  }
  const [rows, answers, confirmed, required] = await Promise.all([
    dbAdmin
      .select({ member: profiles, shelterWizardDone: campParticipationDetails.shelterWizardDone })
      .from(eventParticipations)
      .innerJoin(profiles, and(eq(profiles.id, eventParticipations.profileId), eq(profiles.orgId, orgId)))
      .innerJoin(
        campParticipationDetails,
        and(
          eq(campParticipationDetails.participationId, eventParticipations.id),
          eq(campParticipationDetails.eventId, eventId),
          eq(campParticipationDetails.orgId, orgId),
        ),
      )
      .where(
        and(
          eq(eventParticipations.orgId, orgId),
          eq(eventParticipations.eventId, eventId),
          inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
          isNotNull(eventParticipations.attendanceResponse),
          ne(eventParticipations.attendanceResponse, "not_attending"),
          isNotNull(campParticipationDetails.transportMode),
          eq(profiles.onboardingPasswordDone, true),
        ),
      ),
    listBikeInterestForEvent(orgId, eventId, year),
    dbAdmin
      .select({ userId: shelterAssignments.userId })
      .from(shelterAssignments)
      .innerJoin(shelters, and(eq(shelters.id, shelterAssignments.shelterId), eq(shelters.orgId, orgId)))
      .where(
        and(
          eq(shelterAssignments.orgId, orgId),
          eq(shelterAssignments.status, "confirmed"),
          eq(shelters.eventId, eventId),
        ),
      ),
    dbAdmin.query.documents.findMany({
      where: and(
        requiredDocument(orgId),
        or(eq(documents.eventId, eventId), and(isNull(documents.eventId), eq(documents.year, year))),
      ),
    }),
  ]);
  const unanswered = new Set(answers.filter((row) => row.wantsBikeRental === null).map((row) => row.userId));
  return {
    candidates: rows.filter((row) => unanswered.has(row.member.id)),
    sheltered: new Set(confirmed.map((row) => row.userId)),
    required,
  };
}

/**
 * Email every member who has not answered the bike survey and passes its attendance, profile,
 * shelter and document gates, for the caller's scope (ADR-132). The annual year must already exist
 * in `camp_years`; an event must belong to the camp.
 */
export async function nudgeBikeInterest(orgId: string, scope: BikeNudgeScope) {
  const [origin, sources] = await Promise.all([
    campOrigin(orgId),
    scope.eventId === null ? annualSources(orgId, scope.year) : eventSources(orgId, scope.eventId, scope.year),
  ]);
  const { candidates, sheltered, required } = sources;
  const requiredIds = required
    .filter((doc) => {
      const parsed = parseWaiverContent(doc.content);
      return Boolean(
        doc.filePath ||
          doc.externalUrl ||
          (typeof doc.content === "string" ? doc.content.trim() : parsed.success && parsed.data.sections.length),
      );
    })
    .map((doc) => doc.id);
  const signatures = requiredIds.length
    ? await dbAdmin.query.documentSignatures.findMany({
        where: and(
          eq(documentSignatures.orgId, orgId),
          inArray(documentSignatures.documentId, requiredIds),
          ...(scope.eventId === null
            ? []
            : [or(eq(documentSignatures.eventId, scope.eventId), isNull(documentSignatures.eventId))]),
        ),
      })
    : [];
  const signed = new Map<string, Set<string>>();
  for (const signature of signatures) {
    if (!signature.userId) continue;
    const ids = signed.get(signature.userId) ?? new Set<string>();
    ids.add(signature.documentId);
    signed.set(signature.userId, ids);
  }
  const recipients = candidates.filter(
    ({ member: p, shelterWizardDone }) =>
      p.firstName !== null &&
      p.lastName !== null &&
      p.phone !== null &&
      p.emergencyContactName !== null &&
      p.emergencyContactPhone !== null &&
      (p.dietaryRestrictions?.length ?? 0) > 0 &&
      p.tshirtSize !== null &&
      (shelterWizardDone || sheltered.has(p.id)) &&
      requiredIds.every((id) => signed.get(p.id)?.has(id)),
  );
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < recipients.length; i += 10) {
    const results = await Promise.allSettled(
      recipients.slice(i, i + 10).map(async ({ member }) => {
        if (!member.email) return false;
        const result = await sendEmail({
          orgId,
          memberId: member.id,
          to: member.email,
          subject: "Will you want a camp bike?",
          emailType: "member_logistics_notification",
          react: (
            <BikeEmail
              firstName={member.firstName?.trim() || "there"}
              href={`${origin}${bikeInterestPath(scope)}`}
              booking={false}
            />
          ),
        });
        if (!result.success)
          logError(new Error(result.error ?? "sendEmail failed"), {
            action: "nudgeBikeInterest.send",
            userId: member.id,
          });
        return result.success;
      }),
    );
    for (const result of results) {
      if (result.status === "fulfilled" && result.value) sent++;
      else {
        failed++;
        if (result.status === "rejected") logError(result.reason, { action: "nudgeBikeInterest.send" });
      }
    }
  }
  return { sent, failed };
}
