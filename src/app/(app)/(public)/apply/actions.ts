"use server";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { getOrCreateUserForEmail, submitApplicationForOrg } from "@/lib/applications/submit";
import { getDefaultOrgId } from "@/lib/auth/clerk";
import { getPlatformUser } from "@/lib/auth/platform";
import { db } from "@/lib/drizzle";
import { applications, profiles } from "@/lib/drizzle/schema/schema";

import type { ApplicationFormData } from "./schemas";

export async function submitApplication(data: ApplicationFormData) {
  const orgId = await getDefaultOrgId();
  // Pass year explicitly so submit logic doesn't depend on server clock at
  // call time — caller computes from request context.
  const result = await submitApplicationForOrg({ orgId, data, year: new Date().getFullYear() });
  return result.ok ? { success: true } : { error: result.error };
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
    const user = await getPlatformUser();
    const orgId = await getDefaultOrgId();

    if (!user?.email) {
      return { status: "no_user" as const, email: null, draft: null };
    }

    // Look up profile by Supabase user ID, fallback to email for legacy profiles
    let profile = await db.query.profiles.findFirst({
      columns: { id: true, firstName: true, lastName: true, phone: true, birthday: true, homeCity: true },
      where: and(eq(profiles.supabaseUserId, user.id), eq(profiles.orgId, orgId)),
    });

    if (!profile) {
      profile = await db.query.profiles.findFirst({
        columns: { id: true, firstName: true, lastName: true, phone: true, birthday: true, homeCity: true },
        where: and(eq(profiles.email, user.email), eq(profiles.orgId, orgId)),
      });
    }

    if (!profile) {
      return { status: "no_application" as const, email: user.email, draft: null };
    }

    // Check for any application this year
    const currentYear = new Date().getFullYear();
    const application = await db.query.applications.findFirst({
      where: and(
        eq(applications.userId, profile.id),
        eq(applications.year, currentYear),
        eq(applications.orgId, orgId),
      ),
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
