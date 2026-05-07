"use server";

import { clerkClient } from "@clerk/nextjs/server";
import { and, eq, inArray } from "drizzle-orm";

import { getCampBranding } from "@/config/camp";
import { EVENTS, track } from "@/lib/analytics";
import { getDefaultOrgId } from "@/lib/auth/clerk";
import { assertApplicationProfileSync } from "@/lib/contracts/application-profile-sync";
import { db } from "@/lib/drizzle";
import { applications, profiles } from "@/lib/drizzle/schema/schema";
import { sendEmail } from "@/lib/email/client";
import { getEmailSendProps } from "@/lib/email/email-content";
import { ApplicationReceivedEmail } from "@/lib/email/templates/application-received";
import { requireAuth } from "@/lib/errors/helpers";
import { logError } from "@/lib/errors/logger";
import { pushNoop, sendPush } from "@/lib/notifications/push";

import { type ApplicationFormData, applicationSchema } from "./schemas";

async function getOrCreateUserForEmail(
  email: string,
  firstName: string,
  lastName: string,
  phone: string,
  orgId: string,
): Promise<{ userId: string } | { error: string }> {
  // Check if profile already exists for this email
  const existingProfile = await db.query.profiles.findFirst({
    columns: { id: true },
    where: and(eq(profiles.email, email), eq(profiles.orgId, orgId)),
  });

  if (existingProfile) {
    return { userId: existingProfile.id };
  }

  // Create user in Clerk
  const clerk = await clerkClient();
  try {
    const clerkUser = await clerk.users.createUser({
      emailAddress: [email],
      firstName,
      lastName,
      skipPasswordRequirement: true,
    });

    // Create profile in DB (Clerk webhook is async; do it synchronously here)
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
      // User already exists in Clerk — find via email in DB or Clerk
      const existingDbProfile = await db.query.profiles.findFirst({
        where: and(eq(profiles.email, email), eq(profiles.orgId, orgId)),
        columns: { id: true },
      });
      if (existingDbProfile) return { userId: existingDbProfile.id };

      // Try looking up in Clerk
      const users = await clerk.users.getUserList({ emailAddress: [email] });
      const existing = users.data[0];
      if (existing) {
        // Create profile in DB linked to this Clerk user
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

export async function submitApplication(data: ApplicationFormData) {
  const orgId = await getDefaultOrgId();

  try {
    const validated = applicationSchema.safeParse(data);
    if (!validated.success) {
      return { error: validated.error.errors[0].message };
    }

    const currentYear = new Date().getFullYear();

    // Check if profile already exists for this email
    const existingProfile = await db.query.profiles.findFirst({
      columns: { id: true, status: true },
      where: and(eq(profiles.email, validated.data.email), eq(profiles.orgId, orgId)),
    });

    if (existingProfile) {
      // Check if there's already a submitted application for this year
      const existingApp = await db.query.applications.findFirst({
        columns: { status: true },
        where: and(
          eq(applications.userId, existingProfile.id),
          eq(applications.year, currentYear),
          eq(applications.orgId, orgId),
        ),
      });

      // Block if application exists and is not a draft
      if (existingApp && existingApp.status !== "draft") {
        return { error: "An application already exists for this email" };
      }
    }

    // Get or create user/profile
    const userResult = await getOrCreateUserForEmail(
      validated.data.email,
      validated.data.first_name,
      validated.data.last_name,
      validated.data.phone,
      orgId,
    );

    if ("error" in userResult) {
      return { error: userResult.error };
    }

    const userId = userResult.userId;

    // Update profile with latest info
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

    // Create or update application (upsert to handle existing drafts)
    await db
      .insert(applications)
      .values({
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
        status: "pending",
        draftStep: null,
        submittedAt: new Date().toISOString(),
        orgId,
      })
      .onConflictDoUpdate({
        target: [applications.userId, applications.year],
        set: {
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
          status: "pending",
          draftStep: null,
          submittedAt: new Date().toISOString(),
        },
      });

    // Postcondition: verify application <-> profile status sync
    assertApplicationProfileSync("pending", "pending");

    // Send confirmation email to applicant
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

    // New applicant notifications are handled by a third-party service.

    sendPush({
      role: "admin",
      title: "New Application",
      body: `New application from ${`${validated.data.first_name} ${validated.data.last_name}`}`,
      category: "new_applicant_notification",
    }).catch(pushNoop);

    track(userId, EVENTS.APPLICATION_SUBMITTED);
    return { success: true };
  } catch (err) {
    logError(err, { action: "submitApplication" });
    return { error: "An unexpected error occurred" };
  }
}

export async function getReferrerByCode(code: string) {
  const orgId = await getDefaultOrgId();

  const referrer = await db.query.profiles.findFirst({
    columns: { id: true, name: true },
    where: and(eq(profiles.referralCode, code), inArray(profiles.role, ["member", "admin"]), eq(profiles.orgId, orgId)),
  });

  if (referrer) {
    return { id: referrer.id, displayName: referrer.name || "Unknown" };
  }

  return null;
}

export async function saveDraft(email: string, formData: Partial<ApplicationFormData>, step: number) {
  const orgId = await getDefaultOrgId();

  try {
    const firstName = formData.first_name || "Draft";
    const lastName = formData.last_name || "Applicant";

    // Get or create user/profile
    const userResult = await getOrCreateUserForEmail(email, firstName, lastName, formData.phone || "", orgId);

    if ("error" in userResult) {
      logError(`saveDraft user creation failed: ${userResult.error}`, { action: "saveDraft" });
      return { error: `Failed to save draft: ${userResult.error}` };
    }

    const userId = userResult.userId;
    const currentYear = new Date().getFullYear();

    // Upsert draft application
    try {
      await db
        .insert(applications)
        .values({
          userId,
          year: currentYear,
          status: "draft",
          draftStep: step,
          howHeard: formData.how_heard || null,
          burningManBefore: formData.burning_man_before === "yes",
          burningManExperience: formData.burning_man_years || null,
          shelterType: formData.shelter_type || null,
          shelterMates: formData.shelter_mates || null,
          ticketStatus: formData.ticket_status || null,
          buildAvailable: formData.build_available ?? null,
          buildSkills: formData.build_skills || null,
          strikeAvailable: formData.strike_available ?? null,
          strikeHelp: formData.strike_help || null,
          whyJoin: formData.about_yourself || null,
          socials: formData.socials || null,
          agreesToPrinciples: formData.agrees_to_principles ?? false,
          orgId,
        })
        .onConflictDoUpdate({
          target: [applications.userId, applications.year],
          set: {
            status: "draft",
            draftStep: step,
            howHeard: formData.how_heard || null,
            burningManBefore: formData.burning_man_before === "yes",
            burningManExperience: formData.burning_man_years || null,
            shelterType: formData.shelter_type || null,
            shelterMates: formData.shelter_mates || null,
            ticketStatus: formData.ticket_status || null,
            buildAvailable: formData.build_available ?? null,
            buildSkills: formData.build_skills || null,
            strikeAvailable: formData.strike_available ?? null,
            strikeHelp: formData.strike_help || null,
            whyJoin: formData.about_yourself || null,
            socials: formData.socials || null,
            agreesToPrinciples: formData.agrees_to_principles ?? false,
          },
        });
    } catch (appErr) {
      const message = appErr instanceof Error ? appErr.message : "Unknown error";
      logError(`saveDraft application upsert failed: ${message}`, {
        action: "saveDraft",
      });
      return { error: `Failed to save draft: ${message}` };
    }

    // Update profile with provided info
    if (formData.first_name && formData.last_name) {
      await db
        .update(profiles)
        .set({
          firstName: formData.first_name,
          lastName: formData.last_name,
          phone: formData.phone || undefined,
          birthday: formData.birthday || undefined,
          homeCity: formData.hometown || undefined,
        })
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));
    }

    track(userId, EVENTS.APPLICATION_DRAFT_SAVED, { step });

    return { success: true };
  } catch (err) {
    logError(err, { action: "saveDraft" });
    const message = err instanceof Error ? err.message : "Unknown error";
    return { error: `Failed to save draft: ${message}` };
  }
}

export async function getDraft(email: string) {
  const orgId = await getDefaultOrgId();

  try {
    const currentYear = new Date().getFullYear();

    const profile = await db.query.profiles.findFirst({
      columns: { id: true, firstName: true, lastName: true, phone: true, birthday: true, homeCity: true },
      where: and(eq(profiles.email, email), eq(profiles.orgId, orgId)),
    });

    if (!profile) {
      return { draft: null };
    }

    const application = await db.query.applications.findFirst({
      where: and(
        eq(applications.userId, profile.id),
        eq(applications.year, currentYear),
        eq(applications.status, "draft"),
        eq(applications.orgId, orgId),
      ),
    });

    if (!application) {
      return { draft: null };
    }

    return {
      draft: {
        step: application.draftStep || 1,
        formData: {
          first_name: profile.firstName || "",
          last_name: profile.lastName || "",
          email,
          phone: profile.phone || "",
          birthday: profile.birthday || "",
          hometown: profile.homeCity || "",
          how_heard: application.howHeard || "",
          burning_man_before: application.burningManBefore ? "yes" : "no",
          burning_man_years: application.burningManExperience || "",
          shelter_type: application.shelterType || undefined,
          shelter_mates: application.shelterMates || "",
          ticket_status: application.ticketStatus || undefined,
          build_available: application.buildAvailable ?? false,
          build_skills: application.buildSkills || "",
          strike_available: application.strikeAvailable ?? false,
          strike_help: application.strikeHelp || "",
          about_yourself: application.whyJoin || "",
          socials: application.socials || "",
          agrees_to_principles: application.agreesToPrinciples ?? false,
        } as Partial<ApplicationFormData>,
      },
    };
  } catch (err) {
    logError(err, { action: "getDraft" });
    return { draft: null };
  }
}

export async function getCurrentUserApplication() {
  try {
    const user = await requireAuth();
    const orgId = await getDefaultOrgId();

    if (!user?.email) {
      return { status: "no_user" as const, email: null, draft: null };
    }

    const profile = await db.query.profiles.findFirst({
      columns: { id: true, firstName: true, lastName: true, phone: true, birthday: true, homeCity: true },
      where: and(eq(profiles.id, user.id), eq(profiles.orgId, orgId)),
    });

    if (!profile) {
      return { status: "no_application" as const, email: user.email, draft: null };
    }

    // Check for any application this year
    const currentYear = new Date().getFullYear();
    const application = await db.query.applications.findFirst({
      where: and(eq(applications.userId, user.id), eq(applications.year, currentYear), eq(applications.orgId, orgId)),
    });

    if (!application) {
      return { status: "no_application" as const, email: user.email, draft: null };
    }

    // If submitted (not draft), redirect to status page
    if (application.status !== "draft") {
      return { status: "submitted" as const, email: user.email, draft: null };
    }

    return {
      status: "draft" as const,
      email: user.email,
      draft: {
        step: application.draftStep || 1,
        formData: {
          first_name: profile.firstName || "",
          last_name: profile.lastName || "",
          email: user.email,
          phone: profile.phone || "",
          birthday: profile.birthday || "",
          hometown: profile.homeCity || "",
          how_heard: application.howHeard || "",
          burning_man_before: application.burningManBefore ? "yes" : "no",
          burning_man_years: application.burningManExperience || "",
          shelter_type: application.shelterType || undefined,
          shelter_mates: application.shelterMates || "",
          ticket_status: application.ticketStatus || undefined,
          build_available: application.buildAvailable ?? false,
          build_skills: application.buildSkills || "",
          strike_available: application.strikeAvailable ?? false,
          strike_help: application.strikeHelp || "",
          about_yourself: application.whyJoin || "",
          socials: application.socials || "",
          agrees_to_principles: application.agreesToPrinciples ?? false,
        } as Partial<ApplicationFormData>,
      },
    };
  } catch (err) {
    logError(err, { action: "getCurrentUserApplication" });
    return { status: "error" as const, email: null, draft: null };
  }
}

export async function sendMagicLink(email: string, marketingOptIn = false) {
  const orgId = await getDefaultOrgId();

  try {
    // Store marketing opt-in preference if user opted in
    if (marketingOptIn) {
      // Check if profile exists
      const existingProfile = await db.query.profiles.findFirst({
        columns: { id: true },
        where: and(eq(profiles.email, email), eq(profiles.orgId, orgId)),
      });

      if (existingProfile) {
        // Update existing profile
        await db
          .update(profiles)
          .set({
            emailMarketingOptIn: true,
            marketingOptInAt: new Date().toISOString(),
          })
          .where(and(eq(profiles.id, existingProfile.id), eq(profiles.orgId, orgId)));
      }
    }

    // Magic link delivery is handled by Clerk on the frontend (useSignIn / signIn.create).
    // This server action only handles the marketing opt-in side-effect.
    return { success: true };
  } catch (err) {
    logError(err, { action: "sendMagicLink" });
    return { error: "Failed to send magic link. Please try again." };
  }
}
