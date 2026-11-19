/**
 * Per-camp weekly member reminders (PLA-1214), scoped to events (playa-0i3qp.11.4.4).
 *
 * ADR-089 Node job: for each open published event (see event-windows.ts), send the org's
 * enabled reminder types to that event's participants. Claims reminder_sends
 * (org, event, type, profile, ISO week) before send so a rerun never re-sends, and two events
 * in the same ISO week never suppress each other. Profile-wide types (directory photos) are not
 * about any one event, so they claim the eventless (org, type, profile, ISO week) key and send at
 * most once per profile per week across all open events. Email only — no push.
 */

import { dbAdmin } from "@playa-os/db/client";
import {
  campParticipationDetails,
  documentSignatures,
  documents,
  eventParticipations,
  eventUserPaymentStatus,
  profiles,
  reminderSends,
} from "@playa-os/db/schema";
import { MEMBER_VISIBLE_PARTICIPATION_STATUSES } from "@playa-os/db/schema/event-participation";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";

import { fetchEventMemberReadiness, type MemberReadiness, SHELTER_SETUP_LABEL } from "../gates/bulk";
import { isEventCampLogisticsEnabled, loadEventCapabilityContext } from "../members/event-requirement-status";
import { getEnabledReminderTypes, type ReminderType } from "../settings/reminder-settings";
import { sendEmail } from "./client";
import {
  type EventWindow,
  eventLocalDate,
  isEventOpenForReminders,
  listPublishedEventWindows,
  withEventContext,
} from "./event-windows";
import { type ReadinessBoundReminderType, readinessBoundMembers } from "./reminder-readiness-binding";
import { DocumentReminderEmail } from "./templates/document-reminder";
import { GenericReminderEmail } from "./templates/generic-reminder";
import { OnboardingReminderEmail } from "./templates/onboarding-reminder";
import { PaymentReminderEmail } from "./templates/payment-reminder";

export interface EventReminderStats {
  orgId: string;
  eventId: string;
  sent: number;
  claimed: number;
  skipped: number;
  typeErrors: number;
  deadlineHit: boolean;
  /** Sends per nudge: a readiness-bound reminder type, or a named exempt nudge (PLA-1227). */
  nudges: Record<string, number>;
}

export interface MemberRemindersStats {
  /** Distinct orgs with at least one open event. */
  orgs: number;
  /** Open events processed (one org can run several in the same week). */
  events: number;
  sent: number;
  claimed: number;
  skipped: number;
  /** Events whose run threw before finishing; kept as orgErrors for the job registry contract. */
  orgErrors: number;
  typeErrors: number;
  truncated: boolean;
  deadlineHit: boolean;
  /** Sends per nudge across every event (see EventReminderStats.nudges). */
  nudges: Record<string, number>;
}

export interface MemberRemindersRunOptions {
  deadlineAt?: number;
  /** Injected for tests. */
  now?: Date;
}

const pastDeadline = (deadlineAt: number | undefined): boolean =>
  typeof deadlineAt === "number" && Date.now() >= deadlineAt;

/** ISO week key YYYY-Www (ISO week-year, UTC calendar day). */
export function isoWeekKey(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const year = d.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

interface ReminderClaimKey {
  orgId: string;
  /** NULL claims the eventless key: one send per profile per week across every event. */
  eventId: string | null;
  type: ReminderType;
  profileId: string;
  isoWeek: string;
}

/** Reminder types about the member's shared profile rather than any one event. */
const PROFILE_WIDE_REMINDER_TYPES: ReadonlySet<ReminderType> = new Set(["photo_avatar", "photo_fullsize"]);

/** Ledger event key for a reminder type: the event, or NULL for profile-wide types. */
export function reminderClaimEventId(type: ReminderType, eventId: string): string | null {
  return PROFILE_WIDE_REMINDER_TYPES.has(type) ? null : eventId;
}

/**
 * Claim the weekly ledger row before sending. Returns false if this key was already claimed this
 * ISO week. An event key targets the event partial unique index; a NULL event key targets the
 * eventless (legacy) partial unique index, so a profile-wide reminder sends once per week however
 * many events the member is in.
 */
export async function claimReminderSend(params: ReminderClaimKey): Promise<boolean> {
  const insert = dbAdmin.insert(reminderSends).values({
    orgId: params.orgId,
    eventId: params.eventId,
    type: params.type,
    profileId: params.profileId,
    isoWeek: params.isoWeek,
  });
  const inserted = await (params.eventId === null
    ? insert.onConflictDoNothing({
        target: [reminderSends.orgId, reminderSends.type, reminderSends.profileId, reminderSends.isoWeek],
        where: sql`event_id IS NULL`,
      })
    : insert.onConflictDoNothing({
        target: [
          reminderSends.orgId,
          reminderSends.eventId,
          reminderSends.type,
          reminderSends.profileId,
          reminderSends.isoWeek,
        ],
        where: sql`event_id IS NOT NULL`,
      })
  ).returning({ id: reminderSends.id });
  return inserted.length > 0;
}

async function releaseReminderClaim(params: ReminderClaimKey): Promise<void> {
  await dbAdmin
    .delete(reminderSends)
    .where(
      and(
        eq(reminderSends.orgId, params.orgId),
        params.eventId === null ? isNull(reminderSends.eventId) : eq(reminderSends.eventId, params.eventId),
        eq(reminderSends.type, params.type),
        eq(reminderSends.profileId, params.profileId),
        eq(reminderSends.isoWeek, params.isoWeek),
      ),
    );
}

function firstNameOf(name: string | null | undefined): string {
  const part = name?.trim().split(/\s+/)[0];
  return part || "there";
}

interface SenderContext {
  orgId: string;
  eventId: string;
  eventName: string;
  /** IANA zone of the event; document deadlines are compared on the event's local date. */
  timezone: string;
  slug: string;
  isoWeek: string;
  now: Date;
  deadlineAt?: number;
  /** The event's readiness set, loaded once per event run and shared by every reminder type. */
  readiness: () => Promise<MemberReadiness[]>;
}

interface SenderResult {
  sent: number;
  claimed: number;
  skipped: number;
  nudges: Record<string, number>;
}

type TypeSender = (ctx: SenderContext) => Promise<SenderResult>;

/** Count one send under its nudge name. */
function countNudge(nudges: Record<string, number>, nudge: string): void {
  nudges[nudge] = (nudges[nudge] ?? 0) + 1;
}

function addNudges(total: Record<string, number>, part: Record<string, number>): void {
  for (const [nudge, count] of Object.entries(part)) total[nudge] = (total[nudge] ?? 0) + count;
}

/** Ids of the readiness members a bound reminder type chases (PLA-1227). */
async function boundProfileIds(
  type: ReadinessBoundReminderType,
  readiness: SenderContext["readiness"],
): Promise<Set<string>> {
  return new Set(readinessBoundMembers(type, await readiness()).map((m) => m.id));
}

const memberVisibleParticipation = (orgId: string, eventId: string) => [
  eq(eventParticipations.orgId, orgId),
  eq(eventParticipations.eventId, eventId),
  inArray(eventParticipations.status, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
];

/** A member can be in two events the same week; the subject says which one this is about. */
const eventSubject = (subject: string, eventName: string) => `${subject} (${eventName})`;

type SendAfterClaimResult = "sent" | "failed" | "aborted";

/**
 * Send after a successful claim.
 * - success:true → "sent" (claim kept)
 * - success:false → "failed" (claim kept — email_retry may deliver)
 * - throw → "aborted" (claim released — no delivery attempt recorded)
 * releaseReminderClaim also remains for pre-send bailouts (e.g. documents without deadline).
 */
async function sendAfterClaim(
  params: ReminderClaimKey & { send: () => Promise<{ success: boolean }> },
): Promise<SendAfterClaimResult> {
  try {
    const result = await params.send();
    return result.success ? "sent" : "failed";
  } catch (error) {
    logError(error, {
      action: "sendAfterClaim",
      extra: {
        orgId: params.orgId,
        eventId: params.eventId,
        type: params.type,
        profileId: params.profileId,
        isoWeek: params.isoWeek,
      },
    });
    await releaseReminderClaim({
      orgId: params.orgId,
      eventId: params.eventId,
      type: params.type,
      profileId: params.profileId,
      isoWeek: params.isoWeek,
    });
    return "aborted";
  }
}

const sendPayment: TypeSender = async ({ orgId, eventId, eventName, slug, isoWeek, deadlineAt, readiness }) => {
  const baseUrl = orgOrigin(slug);
  // Dues still incomplete in readiness are the bound chase; any other balance is payment_balance.
  const bound = await boundProfileIds("payment", readiness);
  const paymentUrl = withEventContext(`${baseUrl}/member/pay-dues`, eventId);
  const rows = await dbAdmin
    .select({
      userId: eventUserPaymentStatus.userId,
      name: eventUserPaymentStatus.name,
      email: eventUserPaymentStatus.email,
      balance: eventUserPaymentStatus.balance,
      status: profiles.status,
    })
    .from(eventUserPaymentStatus)
    .innerJoin(profiles, and(eq(profiles.id, eventUserPaymentStatus.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(eventUserPaymentStatus.orgId, orgId),
        eq(eventUserPaymentStatus.eventId, eventId),
        inArray(eventUserPaymentStatus.participationStatus, [...MEMBER_VISIBLE_PARTICIPATION_STATUSES]),
        eq(profiles.status, "active"),
        inArray(eventUserPaymentStatus.paymentStatus, ["unpaid", "partial"]),
      ),
    );

  let sent = 0;
  const nudges: Record<string, number> = {};
  let claimed = 0;
  let skipped = 0;

  for (const row of rows) {
    if (pastDeadline(deadlineAt)) break;
    if (!row.userId || !row.email || !row.name) {
      skipped++;
      continue;
    }
    const balance = Number(row.balance ?? 0);
    if (!(balance > 0)) {
      skipped++;
      continue;
    }

    const claimedOk = await claimReminderSend({
      orgId,
      eventId,
      type: "payment",
      profileId: row.userId,
      isoWeek,
    });
    if (!claimedOk) {
      skipped++;
      continue;
    }
    claimed++;

    const firstName = firstNameOf(row.name);
    const amountOwedStr = balance.toFixed(2);
    const outcome = await sendAfterClaim({
      orgId,
      eventId,
      type: "payment",
      profileId: row.userId,
      isoWeek,
      send: () =>
        sendEmail({
          to: String(row.email),
          subject: eventSubject(`Payment Reminder: $${amountOwedStr} due`, eventName),
          react: PaymentReminderEmail({
            firstName,
            amountOwed: balance,
            dueDate: "ASAP",
            paymentUrl,
          }),
          memberId: row.userId ?? undefined,
          emailType: "payment_reminder",
          orgId,
        }),
    });

    if (outcome === "sent") {
      sent++;
      countNudge(nudges, bound.has(row.userId) ? "payment" : "payment_balance");
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped, nudges };
};

/**
 * Gate requirements carry portal-relative paths. An email needs an absolute link on the org host,
 * and the portal reads `eventId` to select the event this reminder is about.
 */
export function eventActionUrl(baseUrl: string, actionUrl: string, eventId: string): string {
  const absolute = /^https?:\/\//i.test(actionUrl)
    ? actionUrl
    : `${baseUrl}${actionUrl.startsWith("/") ? "" : "/"}${actionUrl}`;
  return withEventContext(absolute, eventId);
}

/** Any member page renders the event-requirements gate; the dashboard is the landing page. */
const EVENT_REQUIREMENTS_PATH = "/member/dashboard";

const sendOnboarding: TypeSender = async ({ orgId, eventId, eventName, slug, isoWeek, deadlineAt, readiness }) => {
  const baseUrl = orgOrigin(slug);
  // Event participants only; explicit not_attending is excluded inside the readiness query.
  const incomplete = readinessBoundMembers("onboarding", await readiness());
  let sent = 0;
  const nudges: Record<string, number> = {};
  let claimed = 0;
  let skipped = 0;

  for (const member of incomplete) {
    if (pastDeadline(deadlineAt)) break;
    if (!member.email) {
      skipped++;
      continue;
    }

    const pendingItems: Array<{ title: string; description: string; actionUrl?: string; actionLabel?: string }> = [];
    for (const gate of [
      member.gateResults.active,
      member.gateResults.profile,
      member.gateResults.shift,
      member.gateResults.shelter,
      member.gateResults.admin,
    ]) {
      for (const req of gate.requirements) {
        if (req.status !== "complete") {
          pendingItems.push({
            title: req.label,
            description: `Please complete: ${req.label}`,
            actionUrl: req.actionUrl ? eventActionUrl(baseUrl, req.actionUrl, eventId) : undefined,
            actionLabel: req.actionLabel,
          });
        }
      }
    }
    // Only self-attested requirements are actionable by the member; organizer-confirmed ones are
    // not theirs to complete. They complete them on the portal's event-requirements gate.
    for (const requirement of member.eventRequirements) {
      if (requirement.completed || requirement.completionMode !== "self_attest") continue;
      pendingItems.push({
        title: requirement.title,
        description: requirement.description || `Please complete: ${requirement.title}`,
        actionUrl: eventActionUrl(baseUrl, EVENT_REQUIREMENTS_PATH, eventId),
        actionLabel: "Complete requirement",
      });
    }
    if (member.shelterSetupPending) {
      pendingItems.push({
        title: SHELTER_SETUP_LABEL,
        description: "Set up or join a shelter for this event.",
        actionUrl: eventActionUrl(baseUrl, EVENT_REQUIREMENTS_PATH, eventId),
        actionLabel: "Set up shelter",
      });
    }
    if (!pendingItems.length) {
      skipped++;
      continue;
    }

    const claimedOk = await claimReminderSend({
      orgId,
      eventId,
      type: "onboarding",
      profileId: member.id,
      isoWeek,
    });
    if (!claimedOk) {
      skipped++;
      continue;
    }
    claimed++;

    const firstName = firstNameOf(member.name);
    const outcome = await sendAfterClaim({
      orgId,
      eventId,
      type: "onboarding",
      profileId: member.id,
      isoWeek,
      send: () =>
        sendEmail({
          to: member.email,
          subject: eventSubject("Quick reminder: complete your onboarding", eventName),
          react: OnboardingReminderEmail({
            firstName,
            pendingItems,
            daysSinceApproval: 0,
          }),
          memberId: member.id,
          emailType: "onboarding_reminder",
          orgId,
        }),
    });

    if (outcome === "sent") {
      sent++;
      countNudge(nudges, "onboarding");
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped, nudges };
};

const sendDocuments: TypeSender = async ({
  orgId,
  eventId,
  eventName,
  timezone,
  slug,
  isoWeek,
  now,
  deadlineAt,
  readiness,
}) => {
  const baseUrl = orgOrigin(slug);
  // Deadlines are local calendar dates, so pace them on the event's own day, not the UTC day.
  const todayStr = eventLocalDate({ timezone }, now);
  const dueDay = new Date(`${todayStr}T00:00:00Z`);

  const docs = await dbAdmin.query.documents.findMany({
    where: and(
      eq(documents.orgId, orgId),
      eq(documents.documentType, "required"),
      eq(documents.isActive, true),
      isNotNull(documents.publishedAt),
      eq(documents.eventId, eventId),
      isNotNull(documents.deadline),
    ),
    columns: { id: true, name: true, deadline: true },
  });

  const actionable = docs.filter((d) => {
    if (!d.deadline) return false;
    const deadline = new Date(`${d.deadline}T00:00:00Z`);
    const daysUntil = Math.ceil((deadline.getTime() - dueDay.getTime()) / 86_400_000);
    return daysUntil <= 7;
  });

  if (!actionable.length) return { sent: 0, claimed: 0, skipped: 0, nudges: {} };
  // The waiver still unsigned in readiness is the bound chase; other due documents are exempt.
  const bound = await boundProfileIds("documents", readiness);

  const activeProfiles = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
    })
    .from(profiles)
    .innerJoin(
      eventParticipations,
      and(
        eq(eventParticipations.profileId, profiles.id),
        ...memberVisibleParticipation(orgId, eventId),
        eq(eventParticipations.attendanceResponse, "attending"),
      ),
    )
    .where(and(eq(profiles.orgId, orgId), eq(profiles.status, "active")));

  // Only signatures for this event count, matching the portal document gate; a retained legacy
  // signature (NULL event) on a document later assigned to this event does not.
  const signatures = await dbAdmin.query.documentSignatures.findMany({
    where: and(
      eq(documentSignatures.orgId, orgId),
      eq(documentSignatures.eventId, eventId),
      inArray(
        documentSignatures.documentId,
        actionable.map((d) => d.id),
      ),
    ),
    columns: { documentId: true, userId: true },
  });
  const signed = new Set(signatures.map((s) => `${s.userId}:${s.documentId}`));

  let sent = 0;
  const nudges: Record<string, number> = {};
  let claimed = 0;
  let skipped = 0;

  for (const profile of activeProfiles) {
    if (pastDeadline(deadlineAt)) break;
    if (!profile.email || !profile.name) {
      skipped++;
      continue;
    }

    const unsigned = actionable.filter((d) => !signed.has(`${profile.id}:${d.id}`));
    if (!unsigned.length) {
      skipped++;
      continue;
    }

    const claimedOk = await claimReminderSend({
      orgId,
      eventId,
      type: "documents",
      profileId: profile.id,
      isoWeek,
    });
    if (!claimedOk) {
      skipped++;
      continue;
    }
    claimed++;

    const doc = unsigned[0];
    if (!doc?.deadline) {
      await releaseReminderClaim({ orgId, eventId, type: "documents", profileId: profile.id, isoWeek });
      claimed--;
      skipped++;
      continue;
    }

    const deadline = new Date(`${doc.deadline}T00:00:00Z`);
    const daysUntil = Math.ceil((deadline.getTime() - dueDay.getTime()) / 86_400_000);
    const reminderType =
      daysUntil < 0
        ? "overdue"
        : daysUntil <= 1
          ? "1day"
          : daysUntil <= 3
            ? "3day"
            : daysUntil <= 7
              ? "7day"
              : "initial";

    const firstName = firstNameOf(profile.name);
    const signUrl = withEventContext(`${baseUrl}/member/documents`, eventId);
    const deadlineLabel = deadline.toLocaleDateString("en-US", {
      timeZone: "UTC",
      year: "numeric",
      month: "short",
      day: "numeric",
    });
    const outcome = await sendAfterClaim({
      orgId,
      eventId,
      type: "documents",
      profileId: profile.id,
      isoWeek,
      send: () =>
        sendEmail({
          to: String(profile.email),
          subject: eventSubject(`Action Required: Sign ${doc.name}`, eventName),
          react: DocumentReminderEmail({
            firstName,
            documentName: doc.name,
            deadline: deadlineLabel,
            signUrl,
            reminderType,
          }),
          memberId: profile.id,
          emailType: "document_reminder",
          orgId,
        }),
    });

    if (outcome === "sent") {
      sent++;
      countNudge(nudges, bound.has(profile.id) ? "documents" : "documents_other_required");
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped, nudges };
};

const sendLogisticsUndecided: TypeSender = async ({
  orgId,
  eventId,
  eventName,
  slug,
  isoWeek,
  deadlineAt,
  readiness,
}) => {
  // Camp logistics questions exist only where the event's effective capabilities enable them.
  if (!isEventCampLogisticsEnabled(await loadEventCapabilityContext(orgId, eventId))) {
    return { sent: 0, claimed: 0, skipped: 0, nudges: {} };
  }
  const baseUrl = orgOrigin(slug);
  // Arrival, departure and transport are readiness items; bike and cook/clean are exempt nudges.
  const bound = await boundProfileIds("logistics_undecided", readiness);
  // Camp logistics live in the optional one-to-one camp_participation_details row; a missing
  // row means every camp field is still undecided.
  const rows = await dbAdmin
    .select({
      userId: eventParticipations.profileId,
      transportMode: campParticipationDetails.transportMode,
      arrivalDate: eventParticipations.arrivalDate,
      departureDate: eventParticipations.departureDate,
      wantsBikeRental: campParticipationDetails.wantsBikeRental,
      cookOrCleanPreference: campParticipationDetails.cookOrCleanPreference,
      name: profiles.name,
      email: profiles.email,
    })
    .from(eventParticipations)
    .innerJoin(profiles, and(eq(profiles.id, eventParticipations.profileId), eq(profiles.orgId, orgId)))
    .leftJoin(
      campParticipationDetails,
      and(
        eq(campParticipationDetails.orgId, orgId),
        eq(campParticipationDetails.eventId, eventId),
        eq(campParticipationDetails.participationId, eventParticipations.id),
      ),
    )
    .where(
      and(
        ...memberVisibleParticipation(orgId, eventId),
        eq(eventParticipations.attendanceResponse, "attending"),
        eq(profiles.status, "active"),
      ),
    );

  let sent = 0;
  const nudges: Record<string, number> = {};
  let claimed = 0;
  let skipped = 0;

  for (const row of rows) {
    if (pastDeadline(deadlineAt)) break;
    if (!row.email) {
      skipped++;
      continue;
    }

    const missingFields: string[] = [];
    if (!row.transportMode) missingFields.push("how you are getting to playa");
    if (!row.arrivalDate) missingFields.push("your arrival date");
    if (!row.departureDate) missingFields.push("your departure date");
    if (row.wantsBikeRental === null) missingFields.push("whether you want a bike");
    if (!row.cookOrCleanPreference) missingFields.push("your cook/clean preference");
    if (!missingFields.length) {
      skipped++;
      continue;
    }

    const claimedOk = await claimReminderSend({
      orgId,
      eventId,
      type: "logistics_undecided",
      profileId: row.userId,
      isoWeek,
    });
    if (!claimedOk) {
      skipped++;
      continue;
    }
    claimed++;

    const firstName = firstNameOf(row.name);
    const actionUrl = withEventContext(`${baseUrl}/member/profile`, eventId);
    const missingList = missingFields.join(", ");
    const outcome = await sendAfterClaim({
      orgId,
      eventId,
      type: "logistics_undecided",
      profileId: row.userId,
      isoWeek,
      send: () =>
        sendEmail({
          to: String(row.email),
          subject: eventSubject("A few logistics questions for camp", eventName),
          react: GenericReminderEmail({
            firstName,
            body: `We still need to know: ${missingList}. Please update your profile.`,
            actionUrl,
            actionLabel: "Update Profile",
            heading: "Camp logistics",
          }),
          memberId: row.userId,
          emailType: "member_logistics_notification",
          orgId,
        }),
    });

    if (outcome === "sent") {
      sent++;
      countNudge(
        nudges,
        bound.has(row.userId)
          ? "logistics_undecided"
          : row.wantsBikeRental === null
            ? "logistics_bike_rental"
            : "logistics_cook_clean",
      );
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped, nudges };
};

const sendPhotoAvatar: TypeSender = async ({ orgId, eventId, slug, isoWeek, deadlineAt }) => {
  const baseUrl = orgOrigin(slug);
  // Profile-wide: one send per profile per week across events, so the subject names no event.
  const claimEventId = reminderClaimEventId("photo_avatar", eventId);
  const rows = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
    })
    .from(profiles)
    .innerJoin(
      eventParticipations,
      and(
        eq(eventParticipations.profileId, profiles.id),
        ...memberVisibleParticipation(orgId, eventId),
        eq(eventParticipations.attendanceResponse, "attending"),
      ),
    )
    .where(
      and(
        eq(profiles.orgId, orgId),
        eq(profiles.status, "active"),
        eq(profiles.onboardingPasswordDone, true),
        isNull(profiles.profilePhotoPath),
      ),
    );

  let sent = 0;
  const nudges: Record<string, number> = {};
  let claimed = 0;
  let skipped = 0;

  for (const member of rows) {
    if (pastDeadline(deadlineAt)) break;
    if (!member.email) {
      skipped++;
      continue;
    }

    const claimedOk = await claimReminderSend({
      orgId,
      eventId: claimEventId,
      type: "photo_avatar",
      profileId: member.id,
      isoWeek,
    });
    if (!claimedOk) {
      skipped++;
      continue;
    }
    claimed++;

    const firstName = firstNameOf(member.name);
    const photoUrl = withEventContext(`${baseUrl}/member/profile`, eventId);
    const outcome = await sendAfterClaim({
      orgId,
      eventId: claimEventId,
      type: "photo_avatar",
      profileId: member.id,
      isoWeek,
      send: () =>
        sendEmail({
          to: String(member.email),
          subject: "Upload your photo for the camp directory",
          react: GenericReminderEmail({
            firstName,
            body: "Please upload a profile photo for the camp directory. This helps everyone recognize you on playa!",
            actionUrl: photoUrl,
            actionLabel: "Upload Photo",
            heading: "Directory photo",
          }),
          memberId: member.id,
          emailType: "announcement",
          orgId,
        }),
    });

    if (outcome === "sent") {
      sent++;
      countNudge(nudges, "photo_avatar");
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped, nudges };
};

const sendPhotoFullsize: TypeSender = async ({ orgId, eventId, slug, isoWeek, deadlineAt }) => {
  const baseUrl = orgOrigin(slug);
  // Profile-wide: one send per profile per week across events, so the subject names no event.
  const claimEventId = reminderClaimEventId("photo_fullsize", eventId);
  const rows = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
    })
    .from(profiles)
    .innerJoin(
      eventParticipations,
      and(
        eq(eventParticipations.profileId, profiles.id),
        ...memberVisibleParticipation(orgId, eventId),
        eq(eventParticipations.attendanceResponse, "attending"),
      ),
    )
    .where(
      and(
        eq(profiles.orgId, orgId),
        eq(profiles.status, "active"),
        isNotNull(profiles.profilePhotoPath),
        isNull(profiles.profilePhotoOriginalPath),
      ),
    );

  let sent = 0;
  const nudges: Record<string, number> = {};
  let claimed = 0;
  let skipped = 0;

  for (const member of rows) {
    if (pastDeadline(deadlineAt)) break;
    if (!member.email) {
      skipped++;
      continue;
    }

    const claimedOk = await claimReminderSend({
      orgId,
      eventId: claimEventId,
      type: "photo_fullsize",
      profileId: member.id,
      isoWeek,
    });
    if (!claimedOk) {
      skipped++;
      continue;
    }
    claimed++;

    const firstName = firstNameOf(member.name);
    const photoUrl = withEventContext(`${baseUrl}/member/profile`, eventId);
    const outcome = await sendAfterClaim({
      orgId,
      eventId: claimEventId,
      type: "photo_fullsize",
      profileId: member.id,
      isoWeek,
      send: () =>
        sendEmail({
          to: String(member.email),
          subject: "Upload your original camp photo",
          react: GenericReminderEmail({
            firstName,
            body: "Please upload the original, full-size version of your camp photo so camp organizers have a clear photo for camp materials.",
            actionUrl: photoUrl,
            actionLabel: "Upload Original Photo",
            heading: "Original camp photo",
          }),
          memberId: member.id,
          emailType: "announcement",
          orgId,
        }),
    });

    if (outcome === "sent") {
      sent++;
      countNudge(nudges, "photo_fullsize");
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped, nudges };
};

const sendAttendanceNudge: TypeSender = async ({ orgId, eventId, eventName, slug, isoWeek, deadlineAt }) => {
  const baseUrl = orgOrigin(slug);
  const rows = await dbAdmin
    .select({
      userId: eventParticipations.profileId,
      name: profiles.name,
      email: profiles.email,
    })
    .from(eventParticipations)
    .innerJoin(profiles, and(eq(profiles.id, eventParticipations.profileId), eq(profiles.orgId, orgId)))
    .where(
      and(
        ...memberVisibleParticipation(orgId, eventId),
        // NULL is a legal unanswered state (creation contract), so nudge it like an explicit undecided.
        or(eq(eventParticipations.attendanceResponse, "undecided"), isNull(eventParticipations.attendanceResponse)),
        eq(profiles.status, "active"),
      ),
    );

  let sent = 0;
  const nudges: Record<string, number> = {};
  let claimed = 0;
  let skipped = 0;

  for (const member of rows) {
    if (pastDeadline(deadlineAt)) break;
    if (!member.email) {
      skipped++;
      continue;
    }

    const claimedOk = await claimReminderSend({
      orgId,
      eventId,
      type: "attendance_nudge",
      profileId: member.userId,
      isoWeek,
    });
    if (!claimedOk) {
      skipped++;
      continue;
    }
    claimed++;

    const firstName = firstNameOf(member.name);
    const profileUrl = withEventContext(`${baseUrl}/member/profile`, eventId);
    const outcome = await sendAfterClaim({
      orgId,
      eventId,
      type: "attendance_nudge",
      profileId: member.userId,
      isoWeek,
      send: () =>
        sendEmail({
          to: String(member.email),
          subject: `Are you coming to ${eventName}?`,
          react: GenericReminderEmail({
            firstName,
            body: `We noticed you haven't confirmed whether you are attending ${eventName}. Please let us know your plans so we can plan accordingly!`,
            actionUrl: profileUrl,
            actionLabel: "Update Status",
            heading: "Camp plans?",
          }),
          memberId: member.userId,
          emailType: "travel_date_nudge",
          orgId,
        }),
    });

    if (outcome === "sent") {
      sent++;
      countNudge(nudges, "attendance_nudge");
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped, nudges };
};

const TYPE_SENDERS: Record<ReminderType, TypeSender> = {
  payment: sendPayment,
  onboarding: sendOnboarding,
  documents: sendDocuments,
  logistics_undecided: sendLogisticsUndecided,
  photo_avatar: sendPhotoAvatar,
  photo_fullsize: sendPhotoFullsize,
  attendance_nudge: sendAttendanceNudge,
};

export async function runEventMemberReminders(
  event: Pick<EventWindow, "orgId" | "slug" | "eventId" | "eventName" | "timezone">,
  opts: MemberRemindersRunOptions = {},
): Promise<EventReminderStats> {
  const { orgId, eventId } = event;
  const now = opts.now ?? new Date();
  const isoWeek = isoWeekKey(now);
  const enabled = await getEnabledReminderTypes(orgId);
  const stats: EventReminderStats = {
    orgId,
    eventId,
    sent: 0,
    claimed: 0,
    skipped: 0,
    typeErrors: 0,
    deadlineHit: false,
    nudges: {},
  };

  if (enabled.size === 0) return stats;

  // One readiness load per event: every bound reminder type projects the same set (PLA-1227).
  let readinessLoad: Promise<MemberReadiness[]> | undefined;
  const readiness = () => {
    readinessLoad ??= fetchEventMemberReadiness(orgId, eventId);
    return readinessLoad;
  };

  for (const type of enabled) {
    if (pastDeadline(opts.deadlineAt)) {
      stats.deadlineHit = true;
      break;
    }
    try {
      const result = await TYPE_SENDERS[type]({
        orgId,
        eventId,
        eventName: event.eventName,
        timezone: event.timezone,
        slug: event.slug,
        isoWeek,
        now,
        deadlineAt: opts.deadlineAt,
        readiness,
      });
      stats.sent += result.sent;
      addNudges(stats.nudges, result.nudges);
      stats.claimed += result.claimed;
      stats.skipped += result.skipped;
      if (pastDeadline(opts.deadlineAt)) stats.deadlineHit = true;
    } catch (error) {
      stats.typeErrors++;
      // Fail closed: a readiness-load failure skips every bound type for this event, so it must reach
      // Sentry with the event and reminder type as tags, not only the typeErrors count (PLA-1227).
      logError(error, {
        action: "runEventMemberReminders.type",
        tags: { job: "member-reminders", orgId, eventId, reminderType: type },
        extra: { orgId, eventId, type },
      });
    }
  }

  return stats;
}

/** Published events whose operating envelope has not ended in their own timezone. */
export async function listOpenReminderEvents(now: Date = new Date()): Promise<EventWindow[]> {
  const windows = await listPublishedEventWindows();
  return windows.filter((event) => isEventOpenForReminders(event, now));
}

export async function runMemberReminders(opts: MemberRemindersRunOptions = {}): Promise<MemberRemindersStats> {
  const stats: MemberRemindersStats = {
    orgs: 0,
    events: 0,
    sent: 0,
    claimed: 0,
    skipped: 0,
    orgErrors: 0,
    typeErrors: 0,
    truncated: false,
    deadlineHit: false,
    nudges: {},
  };

  const openEvents = await listOpenReminderEvents(opts.now ?? new Date());
  stats.events = openEvents.length;
  stats.orgs = new Set(openEvents.map((event) => event.orgId)).size;

  for (const event of openEvents) {
    if (pastDeadline(opts.deadlineAt)) {
      stats.deadlineHit = true;
      stats.truncated = true;
      break;
    }

    try {
      const eventStats = await runEventMemberReminders(event, opts);
      stats.sent += eventStats.sent;
      stats.claimed += eventStats.claimed;
      stats.skipped += eventStats.skipped;
      stats.typeErrors += eventStats.typeErrors;
      addNudges(stats.nudges, eventStats.nudges);
      if (eventStats.deadlineHit) {
        stats.deadlineHit = true;
        stats.truncated = true;
        break;
      }
    } catch (error) {
      stats.orgErrors++;
      logError(error, { action: "runMemberReminders.event", extra: { orgId: event.orgId, eventId: event.eventId } });
    }
  }

  return stats;
}
