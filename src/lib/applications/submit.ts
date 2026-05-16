import { clerkClient } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";

import { type ApplicationFormData, applicationSchema } from "@/app/(app)/(public)/apply/schemas";
import { getCampBranding } from "@/config/camp";
import { EVENTS, track } from "@/lib/analytics";
import { assertApplicationProfileSync } from "@/lib/contracts/application-profile-sync";
import { db } from "@/lib/drizzle";
import { applications, profiles } from "@/lib/drizzle/schema/schema";
import { sendEmail } from "@/lib/email/client";
import { getEmailSendProps } from "@/lib/email/email-content";
import { ApplicationReceivedEmail } from "@/lib/email/templates/application-received";
import { logError } from "@/lib/errors/logger";
import { pushNoop, sendPush } from "@/lib/notifications/push";

export type SubmitApplicationSuccess = {
  applicationId: string;
  profileId: string;
  status: "pending";
};

export type SubmitApplicationErrorCode =
  | "validation"
  | "duplicate"
  | "user_create_failed"
  | "persist_failed"
  | "internal";

export type SubmitApplicationResult =
  | { ok: true; value: SubmitApplicationSuccess }
  | { ok: false; code: SubmitApplicationErrorCode; error: string };

type CreateUserResult = { userId: string } | { error: string };

/**
 * Look up or create a Clerk user + DB profile pair for an email address in a given org.
 *
 * Idempotent: if a profile already exists for (email, orgId), reuses it. If Clerk reports
 * the email already exists, falls back to looking up the Clerk user by email and creating
 * the missing DB profile linked to it.
 */
export async function getOrCreateUserForEmail(
  email: string,
  firstName: string,
  lastName: string,
  phone: string,
  orgId: string,
): Promise<CreateUserResult> {
  const existingProfile = await db.query.profiles.findFirst({
    columns: { id: true },
    where: and(eq(profiles.email, email), eq(profiles.orgId, orgId)),
  });

  if (existingProfile) {
    return { userId: existingProfile.id };
  }

  const clerk = await clerkClient();
  try {
    const clerkUser = await clerk.users.createUser({
      emailAddress: [email],
      firstName,
      lastName,
      skipPasswordRequirement: true,
    });

    const profileId = crypto.randomUUID();
    const referralCode = crypto.randomUUID().slice(0, 8);
    await db
      .insert(profiles)
      .values({
        id: profileId,
        clerkUserId: clerkUser.id,
        email,
        firstName,
        lastName,
        phone,
        referralCode,
        orgId,
        role: "applicant",
        status: "applicant",
      })
      .onConflictDoNothing();

    return { userId: profileId };
  } catch (err: unknown) {
    const errObj = err as { errors?: { code: string }[] };
    if (errObj?.errors?.[0]?.code === "form_identifier_exists") {
      const existingDbProfile = await db.query.profiles.findFirst({
        where: and(eq(profiles.email, email), eq(profiles.orgId, orgId)),
        columns: { id: true },
      });
      if (existingDbProfile) return { userId: existingDbProfile.id };

      const users = await clerk.users.getUserList({ emailAddress: [email] });
      const existing = users.data[0];
      if (existing) {
        const newProfileId = crypto.randomUUID();
        const newReferralCode = crypto.randomUUID().slice(0, 8);
        await db
          .insert(profiles)
          .values({
            id: newProfileId,
            clerkUserId: existing.id,
            email,
            firstName,
            lastName,
            phone,
            referralCode: newReferralCode,
            orgId,
            role: "applicant",
            status: "applicant",
          })
          .onConflictDoNothing();
        return { userId: newProfileId };
      }
    }
    logError(err, { action: "getOrCreateUserForEmail" });
    return { error: "Failed to create user" };
  }
}

/**
 * Core application-submission flow, parameterized by orgId so it can be invoked from:
 *   - the internal server action at src/app/(app)/(public)/apply/actions.ts (uses getDefaultOrgId())
 *   - the public embed API at src/app/api/embed/v1/applications/route.ts (uses camp-key-resolved orgId)
 */
export async function submitApplicationForOrg(input: {
  orgId: string;
  data: ApplicationFormData;
}): Promise<SubmitApplicationResult> {
  const { orgId, data } = input;

  try {
    const validated = applicationSchema.safeParse(data);
    if (!validated.success) {
      return { ok: false, code: "validation", error: validated.error.issues[0].message };
    }

    const currentYear = new Date().getFullYear();

    const existingProfile = await db.query.profiles.findFirst({
      columns: { id: true, status: true },
      where: and(eq(profiles.email, validated.data.email), eq(profiles.orgId, orgId)),
    });

    if (existingProfile) {
      const existingApp = await db.query.applications.findFirst({
        columns: { status: true },
        where: and(
          eq(applications.userId, existingProfile.id),
          eq(applications.year, currentYear),
          eq(applications.orgId, orgId),
        ),
      });

      if (existingApp && existingApp.status !== "draft") {
        return { ok: false, code: "duplicate", error: "An application already exists for this email" };
      }
    }

    const userResult = await getOrCreateUserForEmail(
      validated.data.email,
      validated.data.first_name,
      validated.data.last_name,
      validated.data.phone,
      orgId,
    );

    if ("error" in userResult) {
      return { ok: false, code: "user_create_failed", error: userResult.error };
    }

    const userId = userResult.userId;

    await db
      .update(profiles)
      .set({
        firstName: validated.data.first_name,
        lastName: validated.data.last_name,
        phone: validated.data.phone,
        status: "pending",
        birthday: validated.data.birthday || null,
        homeCity: validated.data.hometown || null,
      })
      .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));

    const submittedAt = new Date().toISOString();
    const insertValues = {
      userId,
      year: currentYear,
      howHeard: validated.data.how_heard,
      burningManBefore: validated.data.burning_man_before === "yes",
      burningManExperience: validated.data.burning_man_years || null,
      shelterType: validated.data.shelter_type,
      shelterMates: validated.data.shelter_mates || null,
      ticketStatus: validated.data.ticket_status,
      buildAvailable: validated.data.build_available,
      buildSkills: validated.data.build_skills || null,
      strikeAvailable: validated.data.strike_available,
      strikeHelp: validated.data.strike_help || null,
      whyJoin: validated.data.about_yourself,
      socials: validated.data.socials || null,
      agreesToPrinciples: true,
      status: "pending" as const,
      draftStep: null,
      submittedAt,
      orgId,
    };

    const inserted = await db
      .insert(applications)
      .values(insertValues)
      .onConflictDoUpdate({
        target: [applications.userId, applications.year],
        set: {
          howHeard: insertValues.howHeard,
          burningManBefore: insertValues.burningManBefore,
          burningManExperience: insertValues.burningManExperience,
          shelterType: insertValues.shelterType,
          shelterMates: insertValues.shelterMates,
          ticketStatus: insertValues.ticketStatus,
          buildAvailable: insertValues.buildAvailable,
          buildSkills: insertValues.buildSkills,
          strikeAvailable: insertValues.strikeAvailable,
          strikeHelp: insertValues.strikeHelp,
          whyJoin: insertValues.whyJoin,
          socials: insertValues.socials,
          agreesToPrinciples: true,
          status: "pending",
          draftStep: null,
          submittedAt,
        },
      })
      .returning({ id: applications.id });

    const applicationId = inserted[0]?.id;
    if (!applicationId) {
      return { ok: false, code: "persist_failed", error: "Failed to persist application" };
    }

    assertApplicationProfileSync("pending", "pending");

    const firstName = validated.data.first_name;
    const emailProps = await getEmailSendProps(
      "application_received",
      { firstName },
      { defaultSubject: `${getCampBranding().name}: We received your application!` },
    );
    await sendEmail({
      to: validated.data.email,
      subject: emailProps.subject,
      react: ApplicationReceivedEmail({
        firstName,
        content: emailProps.templateContent,
        baseContent: emailProps.baseContent,
      }),
      memberId: userId,
      emailType: "application_received",
      orgId,
    });

    sendPush({
      userIds: [userId],
      title: "Application Received",
      body: `We received your ${getCampBranding().name} application!`,
      category: "application_received",
      data: { type: "application", id: userId },
    }).catch(pushNoop);

    sendPush({
      role: "admin",
      title: "New Application",
      body: `New application from ${`${validated.data.first_name} ${validated.data.last_name}`}`,
      category: "new_applicant_notification",
    }).catch(pushNoop);

    track(userId, EVENTS.APPLICATION_SUBMITTED);

    return {
      ok: true,
      value: { applicationId, profileId: userId, status: "pending" },
    };
  } catch (err) {
    logError(err, { action: "submitApplicationForOrg" });
    return { ok: false, code: "internal", error: "An unexpected error occurred" };
  }
}
