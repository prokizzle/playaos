import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { assertApplicationProfileSync } from "@playa-os/portal-data/contracts/application-profile-sync";
import { pushNoop, sendPush } from "@playa-os/portal-data/notifications/push";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { buildSupabaseUserMetadata, isDuplicateSupabaseUserError } from "@playa-os/portal-infra/supabase/admin";
import { createServiceClient } from "@playa-os/portal-infra/supabase/server";
import { type ApplicationFormData, applicationSchema } from "@playaos/api-client/schemas";
import { and, eq, or } from "drizzle-orm";

import { EVENTS, track } from "@/lib/analytics";
import { db } from "@/lib/drizzle";
import { applications, profiles } from "@/lib/drizzle/schema/schema";
import { sendEmail } from "@/lib/email/client";
import { getEmailSendProps } from "@/lib/email/email-content";
import { ApplicationReceivedEmail } from "@/lib/email/templates/application-received";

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
  | "unauthenticated"
  | "internal";

export type SubmitApplicationResult =
  | { ok: true; value: SubmitApplicationSuccess }
  | { ok: false; code: SubmitApplicationErrorCode; error: string };

type CreateUserResult = { userId: string } | { error: string };

type SupabaseAdminClient = ReturnType<typeof createServiceClient>;

async function findSupabaseUserByEmail(supabase: SupabaseAdminClient, email: string) {
  const normalizedEmail = email.toLowerCase();
  const perPage = 1000;
  let page = 1;

  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) throw error;

    const user = data.users.find((candidate) => candidate.email?.toLowerCase() === normalizedEmail);
    if (user) return user;
    if (data.users.length < perPage) return null;
    page += 1;
  }
}

async function findProfileForSupabaseUser(email: string, supabaseUserId: string, orgId: string) {
  return db.query.profiles.findFirst({
    where: and(eq(profiles.orgId, orgId), or(eq(profiles.supabaseUserId, supabaseUserId), eq(profiles.email, email))),
    columns: { id: true },
  });
}

/**
 * Look up or create a Supabase user + DB profile pair for an email address in a given org.
 *
 * Idempotent: if a profile already exists for (email, orgId), reuses it. If Supabase reports
 * the email already exists, falls back to looking up the Supabase user by email and creating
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

  const supabase = createServiceClient();
  try {
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      email_confirm: true,
      user_metadata: buildSupabaseUserMetadata(firstName, lastName),
    });

    if (error) {
      if (!isDuplicateSupabaseUserError(error)) throw error;
      const existing = await findSupabaseUserByEmail(supabase, email);
      if (!existing?.id) throw error;

      const existingDbProfile = await findProfileForSupabaseUser(email, existing.id, orgId);
      if (existingDbProfile) return { userId: existingDbProfile.id };

      const newProfileId = crypto.randomUUID();
      const newReferralCode = crypto.randomUUID().slice(0, 8);
      const insertedProfiles = await db
        .insert(profiles)
        .values({
          id: newProfileId,
          supabaseUserId: existing.id,
          email,
          firstName,
          lastName,
          phone,
          referralCode: newReferralCode,
          orgId,
          role: "applicant",
          status: "applicant",
        })
        .onConflictDoNothing()
        .returning({ id: profiles.id });
      const insertedProfile = insertedProfiles[0] ?? (await findProfileForSupabaseUser(email, existing.id, orgId));
      if (!insertedProfile) throw new Error("Failed to create profile");
      return { userId: insertedProfile.id };
    }

    if (!data.user?.id) throw new Error("Failed to create user");

    const profileId = crypto.randomUUID();
    const referralCode = crypto.randomUUID().slice(0, 8);
    const insertedProfiles = await db
      .insert(profiles)
      .values({
        id: profileId,
        supabaseUserId: data.user.id,
        email,
        firstName,
        lastName,
        phone,
        referralCode,
        orgId,
        role: "applicant",
        status: "applicant",
      })
      .onConflictDoNothing()
      .returning({ id: profiles.id });

    const insertedProfile = insertedProfiles[0] ?? (await findProfileForSupabaseUser(email, data.user.id, orgId));
    if (!insertedProfile) throw new Error("Failed to create profile");
    return { userId: insertedProfile.id };
  } catch (err: unknown) {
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
  /**
   * If the caller has already authenticated the applicant (e.g. PLA-573 T25
   * Bearer-authenticated embed submission), pass the profile id here. Skips
   * the email-based profile lookup + auth-user creation; the duplicate-app
   * check still runs against this user id.
   */
  authenticatedProfileId?: string;
  /**
   * Application year. Callers should derive from domain data (org/camp config
   * or, for now, the request time at the caller's timezone). Defaults to the
   * server-clock year when omitted, preserving back-compat for legacy callers.
   */
  year?: number;
}): Promise<SubmitApplicationResult> {
  const { orgId, data, authenticatedProfileId } = input;

  try {
    const validated = applicationSchema.safeParse(data);
    if (!validated.success) {
      return { ok: false, code: "validation", error: validated.error.issues[0].message };
    }

    const currentYear = input.year ?? new Date().getFullYear();

    let userId: string;
    // Stored profile data used for outbound notifications in the authenticated path.
    // We never trust the submitted form's email/name to send emails or notify when the
    // caller proved identity via Bearer token — otherwise an authenticated user could
    // submit a form with a different email and trigger emails to that address.
    let notifyEmail: string;
    let notifyFirstName: string;
    let notifyLastName: string;
    if (authenticatedProfileId) {
      userId = authenticatedProfileId;
      const storedProfile = await db.query.profiles.findFirst({
        columns: { email: true, firstName: true, lastName: true },
        where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
      });
      if (!storedProfile) {
        return { ok: false, code: "unauthenticated", error: "Authenticated profile not found in org" };
      }
      notifyEmail = storedProfile.email;
      // Don't fall back to form-submitted names — an authenticated caller could
      // otherwise influence outbound email/admin-push content. Default to
      // "Member" so notifications still render when the stored profile has
      // null first/last name (e.g., legacy profile created pre-name-prompt).
      notifyFirstName = storedProfile.firstName ?? "Member";
      notifyLastName = storedProfile.lastName ?? "";
    } else {
      notifyEmail = validated.data.email;
      notifyFirstName = validated.data.first_name;
      notifyLastName = validated.data.last_name;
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
        validated.data.phone ?? "",
        orgId,
      );

      if ("error" in userResult) {
        return { ok: false, code: "user_create_failed", error: userResult.error };
      }

      userId = userResult.userId;
    }

    // Duplicate-app check also runs for the authenticated path — guards against
    // a re-submission for the same year by the same user.
    if (authenticatedProfileId) {
      const existingApp = await db.query.applications.findFirst({
        columns: { status: true },
        where: and(eq(applications.userId, userId), eq(applications.year, currentYear), eq(applications.orgId, orgId)),
      });
      if (existingApp && existingApp.status !== "draft") {
        return { ok: false, code: "duplicate", error: "An application already exists for this account" };
      }
    }

    // Only update the profile from form data in the anonymous path. In the authenticated
    // path the profile is already established and shouldn't be silently overwritten by
    // form fields a caller could vary independently of their session.
    if (authenticatedProfileId) {
      // Authenticated path: only sync the status (the invariant assertion below
      // requires profile.status === "pending"). Do NOT overwrite firstName/lastName/etc
      // from form data — the stored profile is authoritative for an authenticated user.
      await db
        .update(profiles)
        .set({ status: "pending" })
        .where(and(eq(profiles.id, userId), eq(profiles.orgId, orgId)));
    } else {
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
    }

    const submittedAt = new Date().toISOString();
    const insertValues = {
      userId,
      year: currentYear,
      howHeard: validated.data.how_heard ?? null,
      burningManBefore:
        validated.data.burning_man_before === "yes" ? true : validated.data.burning_man_before === "no" ? false : null,
      burningManExperience: validated.data.burning_man_years || null,
      shelterType: validated.data.shelter_type ?? null,
      shelterMates: validated.data.shelter_mates || null,
      ticketStatus: validated.data.ticket_status ?? null,
      buildAvailable: validated.data.build_available ?? null,
      buildSkills: validated.data.build_skills || null,
      strikeAvailable: validated.data.strike_available ?? null,
      strikeHelp: validated.data.strike_help || null,
      whyJoin: validated.data.about_yourself || null,
      socials: validated.data.socials || null,
      agreesToPrinciples: validated.data.agrees_to_principles ?? true,
      customFields: validated.data.custom_fields ?? {},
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
          agreesToPrinciples: insertValues.agreesToPrinciples,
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

    const firstName = notifyFirstName;
    const emailProps = await getEmailSendProps(
      "application_received",
      { firstName },
      { defaultSubject: `${getCampBranding().name}: We received your application!` },
    );
    await sendEmail({
      to: notifyEmail,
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
      orgId,
      title: "Application Received",
      body: `We received your ${getCampBranding().name} application!`,
      category: "application_received",
      data: { type: "application", id: userId },
    }).catch(pushNoop);

    sendPush({
      role: "admin",
      orgId,
      title: "New Application",
      body: `New application from ${`${notifyFirstName} ${notifyLastName}`}`,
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
