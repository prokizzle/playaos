/**
 * Per-camp weekly member reminders (PLA-1214).
 *
 * ADR-089 Node job: for each org with an active camp year, send enabled reminder
 * types. Claims reminder_sends (org, type, profile, ISO week) before send so a
 * rerun never re-sends. Email only — no push.
 */

import { dbAdmin } from "@playa-os/db/client";
import {
  campYears,
  documentSignatures,
  documents,
  memberCampYears,
  organizations,
  profiles,
  reminderSends,
  userPaymentStatus,
} from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { orgOrigin } from "@playa-os/shared";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";

import { fetchAllMemberReadiness } from "../gates/bulk";
import { getEnabledReminderTypes, type ReminderType } from "../settings/reminder-settings";
import { sendEmail } from "./client";
import { DocumentReminderEmail } from "./templates/document-reminder";
import { GenericReminderEmail } from "./templates/generic-reminder";
import { OnboardingReminderEmail } from "./templates/onboarding-reminder";
import { PaymentReminderEmail } from "./templates/payment-reminder";

export interface OrgReminderStats {
  orgId: string;
  year: number;
  sent: number;
  claimed: number;
  skipped: number;
  typeErrors: number;
  deadlineHit: boolean;
}

export interface MemberRemindersStats {
  orgs: number;
  sent: number;
  claimed: number;
  skipped: number;
  orgErrors: number;
  typeErrors: number;
  truncated: boolean;
  deadlineHit: boolean;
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

/** Claim the weekly ledger row before sending. Returns false if already sent this week. */
export async function claimReminderSend(params: {
  orgId: string;
  type: ReminderType;
  profileId: string;
  isoWeek: string;
}): Promise<boolean> {
  const inserted = await dbAdmin
    .insert(reminderSends)
    .values({
      orgId: params.orgId,
      type: params.type,
      profileId: params.profileId,
      isoWeek: params.isoWeek,
    })
    .onConflictDoNothing({
      target: [reminderSends.orgId, reminderSends.type, reminderSends.profileId, reminderSends.isoWeek],
    })
    .returning({ id: reminderSends.id });
  return inserted.length > 0;
}

async function releaseReminderClaim(params: {
  orgId: string;
  type: ReminderType;
  profileId: string;
  isoWeek: string;
}): Promise<void> {
  await dbAdmin
    .delete(reminderSends)
    .where(
      and(
        eq(reminderSends.orgId, params.orgId),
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

type TypeSender = (ctx: {
  orgId: string;
  slug: string;
  year: number;
  isoWeek: string;
  now: Date;
  deadlineAt?: number;
}) => Promise<{ sent: number; claimed: number; skipped: number }>;

type SendAfterClaimResult = "sent" | "failed" | "aborted";

/**
 * Send after a successful claim.
 * - success:true → "sent" (claim kept)
 * - success:false → "failed" (claim kept — email_retry may deliver)
 * - throw → "aborted" (claim released — no delivery attempt recorded)
 * releaseReminderClaim also remains for pre-send bailouts (e.g. documents without deadline).
 */
async function sendAfterClaim(params: {
  orgId: string;
  type: ReminderType;
  profileId: string;
  isoWeek: string;
  send: () => Promise<{ success: boolean }>;
}): Promise<SendAfterClaimResult> {
  try {
    const result = await params.send();
    return result.success ? "sent" : "failed";
  } catch (error) {
    logError(error, {
      action: "sendAfterClaim",
      extra: {
        orgId: params.orgId,
        type: params.type,
        profileId: params.profileId,
        isoWeek: params.isoWeek,
      },
    });
    await releaseReminderClaim({
      orgId: params.orgId,
      type: params.type,
      profileId: params.profileId,
      isoWeek: params.isoWeek,
    });
    return "aborted";
  }
}

const sendPayment: TypeSender = async ({ orgId, slug, year, isoWeek, deadlineAt }) => {
  const baseUrl = orgOrigin(slug);
  const paymentUrl = `${baseUrl}/member/pay-dues`;
  const rows = await dbAdmin
    .select({
      userId: userPaymentStatus.userId,
      name: userPaymentStatus.name,
      email: userPaymentStatus.email,
      balance: userPaymentStatus.balance,
      status: profiles.status,
    })
    .from(userPaymentStatus)
    .innerJoin(profiles, and(eq(profiles.id, userPaymentStatus.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(userPaymentStatus.orgId, orgId),
        eq(userPaymentStatus.year, year),
        eq(profiles.status, "active"),
        inArray(userPaymentStatus.paymentStatus, ["unpaid", "partial"]),
      ),
    );

  let sent = 0;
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
      type: "payment",
      profileId: row.userId,
      isoWeek,
      send: () =>
        sendEmail({
          to: String(row.email),
          subject: `Payment Reminder: $${amountOwedStr} due`,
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
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped };
};

const sendOnboarding: TypeSender = async ({ orgId, slug: _slug, year, isoWeek, deadlineAt }) => {
  void _slug;
  const members = await fetchAllMemberReadiness(orgId);
  // Exclude explicit not_attending — onboarding nudges are for people still camping.
  const notAttendingRows = await dbAdmin
    .select({ userId: memberCampYears.userId })
    .from(memberCampYears)
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        eq(memberCampYears.attendanceResponse, "not_attending"),
      ),
    );
  const notAttending = new Set(notAttendingRows.map((r) => r.userId));
  const incomplete = members.filter((m) => m.readinessPercent < 100 && !notAttending.has(m.id));
  let sent = 0;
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
            actionUrl: req.actionUrl,
            actionLabel: req.actionLabel,
          });
        }
      }
    }
    if (!pendingItems.length) {
      skipped++;
      continue;
    }

    const claimedOk = await claimReminderSend({
      orgId,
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
      type: "onboarding",
      profileId: member.id,
      isoWeek,
      send: () =>
        sendEmail({
          to: member.email,
          subject: "Quick reminder: complete your onboarding",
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
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped };
};

const sendDocuments: TypeSender = async ({ orgId, slug, year, isoWeek, now, deadlineAt }) => {
  const baseUrl = orgOrigin(slug);
  const todayStr = now.toISOString().slice(0, 10);
  const dueDay = new Date(`${todayStr}T00:00:00Z`);

  const docs = await dbAdmin.query.documents.findMany({
    where: and(
      eq(documents.orgId, orgId),
      eq(documents.documentType, "required"),
      eq(documents.isActive, true),
      isNotNull(documents.publishedAt),
      eq(documents.year, year),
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

  if (!actionable.length) return { sent: 0, claimed: 0, skipped: 0 };

  const activeProfiles = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
    })
    .from(profiles)
    .innerJoin(
      memberCampYears,
      and(eq(memberCampYears.userId, profiles.id), eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year)),
    )
    .where(
      and(
        eq(profiles.orgId, orgId),
        eq(profiles.status, "active"),
        eq(memberCampYears.attendanceResponse, "attending"),
      ),
    );

  const signatures = await dbAdmin.query.documentSignatures.findMany({
    where: and(
      eq(documentSignatures.orgId, orgId),
      inArray(
        documentSignatures.documentId,
        actionable.map((d) => d.id),
      ),
    ),
    columns: { documentId: true, userId: true },
  });
  const signed = new Set(signatures.map((s) => `${s.userId}:${s.documentId}`));

  let sent = 0;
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
      await releaseReminderClaim({ orgId, type: "documents", profileId: profile.id, isoWeek });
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
    const signUrl = `${baseUrl}/member/documents`;
    const deadlineLabel = deadline.toLocaleDateString("en-US", {
      timeZone: "UTC",
      year: "numeric",
      month: "short",
      day: "numeric",
    });
    const outcome = await sendAfterClaim({
      orgId,
      type: "documents",
      profileId: profile.id,
      isoWeek,
      send: () =>
        sendEmail({
          to: String(profile.email),
          subject: `Action Required: Sign ${doc.name}`,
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
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped };
};

const sendLogisticsUndecided: TypeSender = async ({ orgId, slug, year, isoWeek, deadlineAt }) => {
  const baseUrl = orgOrigin(slug);
  const rows = await dbAdmin
    .select({
      userId: memberCampYears.userId,
      transportMode: memberCampYears.transportMode,
      arrivalDate: memberCampYears.arrivalDate,
      departureDate: memberCampYears.departureDate,
      wantsBikeRental: memberCampYears.wantsBikeRental,
      cookOrCleanPreference: memberCampYears.cookOrCleanPreference,
      name: profiles.name,
      email: profiles.email,
    })
    .from(memberCampYears)
    .innerJoin(profiles, and(eq(profiles.id, memberCampYears.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        eq(memberCampYears.attendanceResponse, "attending"),
        eq(profiles.status, "active"),
      ),
    );

  let sent = 0;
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
    const actionUrl = `${baseUrl}/member/profile`;
    const missingList = missingFields.join(", ");
    const outcome = await sendAfterClaim({
      orgId,
      type: "logistics_undecided",
      profileId: row.userId,
      isoWeek,
      send: () =>
        sendEmail({
          to: String(row.email),
          subject: "A few logistics questions for camp",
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
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped };
};

const sendPhotoAvatar: TypeSender = async ({ orgId, slug, year, isoWeek, deadlineAt }) => {
  const baseUrl = orgOrigin(slug);
  const rows = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
    })
    .from(profiles)
    .innerJoin(
      memberCampYears,
      and(
        eq(memberCampYears.userId, profiles.id),
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        eq(memberCampYears.attendanceResponse, "attending"),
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
    const photoUrl = `${baseUrl}/member/profile`;
    const outcome = await sendAfterClaim({
      orgId,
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
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped };
};

const sendPhotoFullsize: TypeSender = async ({ orgId, slug, year, isoWeek, deadlineAt }) => {
  const baseUrl = orgOrigin(slug);
  const rows = await dbAdmin
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
    })
    .from(profiles)
    .innerJoin(
      memberCampYears,
      and(
        eq(memberCampYears.userId, profiles.id),
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        eq(memberCampYears.attendanceResponse, "attending"),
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
    const photoUrl = `${baseUrl}/member/profile`;
    const outcome = await sendAfterClaim({
      orgId,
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
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped };
};

const sendAttendanceNudge: TypeSender = async ({ orgId, slug, year, isoWeek, deadlineAt }) => {
  const baseUrl = orgOrigin(slug);
  const rows = await dbAdmin
    .select({
      userId: memberCampYears.userId,
      name: profiles.name,
      email: profiles.email,
    })
    .from(memberCampYears)
    .innerJoin(profiles, and(eq(profiles.id, memberCampYears.userId), eq(profiles.orgId, orgId)))
    .where(
      and(
        eq(memberCampYears.orgId, orgId),
        eq(memberCampYears.year, year),
        eq(memberCampYears.attendanceResponse, "undecided"),
        eq(profiles.status, "active"),
      ),
    );

  let sent = 0;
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
    const profileUrl = `${baseUrl}/member/profile`;
    const outcome = await sendAfterClaim({
      orgId,
      type: "attendance_nudge",
      profileId: member.userId,
      isoWeek,
      send: () =>
        sendEmail({
          to: String(member.email),
          subject: "Are you coming to camp this year?",
          react: GenericReminderEmail({
            firstName,
            body: "We noticed you haven't confirmed whether you are attending camp this year. Please let us know your plans so we can plan accordingly!",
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
    } else {
      skipped++;
      if (outcome === "aborted") claimed--;
    }
  }

  return { sent, claimed, skipped };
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

export async function runOrgMemberReminders(
  orgId: string,
  slug: string,
  year: number,
  opts: MemberRemindersRunOptions = {},
): Promise<OrgReminderStats> {
  const now = opts.now ?? new Date();
  const isoWeek = isoWeekKey(now);
  const enabled = await getEnabledReminderTypes(orgId);
  const stats: OrgReminderStats = {
    orgId,
    year,
    sent: 0,
    claimed: 0,
    skipped: 0,
    typeErrors: 0,
    deadlineHit: false,
  };

  if (enabled.size === 0) return stats;

  for (const type of enabled) {
    if (pastDeadline(opts.deadlineAt)) {
      stats.deadlineHit = true;
      break;
    }
    try {
      const result = await TYPE_SENDERS[type]({
        orgId,
        slug,
        year,
        isoWeek,
        now,
        deadlineAt: opts.deadlineAt,
      });
      stats.sent += result.sent;
      stats.claimed += result.claimed;
      stats.skipped += result.skipped;
      if (pastDeadline(opts.deadlineAt)) stats.deadlineHit = true;
    } catch (error) {
      stats.typeErrors++;
      logError(error, { action: "runOrgMemberReminders.type", extra: { orgId, type } });
    }
  }

  return stats;
}

/** Orgs that currently have an active camp year (skip camps with none). */
export async function listOrgsWithActiveCampYear(): Promise<Array<{ orgId: string; slug: string; year: number }>> {
  const rows = await dbAdmin
    .select({
      orgId: campYears.orgId,
      year: campYears.year,
      slug: organizations.slug,
    })
    .from(campYears)
    .innerJoin(organizations, eq(organizations.id, campYears.orgId))
    .where(eq(campYears.status, "active"));

  return rows.map((r) => ({ orgId: r.orgId, slug: r.slug, year: r.year }));
}

export async function runMemberReminders(opts: MemberRemindersRunOptions = {}): Promise<MemberRemindersStats> {
  const stats: MemberRemindersStats = {
    orgs: 0,
    sent: 0,
    claimed: 0,
    skipped: 0,
    orgErrors: 0,
    typeErrors: 0,
    truncated: false,
    deadlineHit: false,
  };

  const camps = await listOrgsWithActiveCampYear();
  stats.orgs = camps.length;

  for (const camp of camps) {
    if (pastDeadline(opts.deadlineAt)) {
      stats.deadlineHit = true;
      stats.truncated = true;
      break;
    }

    try {
      const orgStats = await runOrgMemberReminders(camp.orgId, camp.slug, camp.year, opts);
      stats.sent += orgStats.sent;
      stats.claimed += orgStats.claimed;
      stats.skipped += orgStats.skipped;
      stats.typeErrors += orgStats.typeErrors;
      if (orgStats.deadlineHit) {
        stats.deadlineHit = true;
        stats.truncated = true;
        break;
      }
    } catch (error) {
      stats.orgErrors++;
      logError(error, { action: "runMemberReminders.org", extra: { orgId: camp.orgId } });
    }
  }

  return stats;
}
