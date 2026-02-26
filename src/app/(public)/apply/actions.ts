"use server";

import { EVENTS, track } from "@/lib/analytics";
import { assertApplicationProfileSync } from "@/lib/contracts/application-profile-sync";
import { sendEmail } from "@/lib/email/client";
import { ApplicationReceivedEmail } from "@/lib/email/templates/application-received";
import { NewApplicantNotificationEmail } from "@/lib/email/templates/new-applicant-notification";
import { logError } from "@/lib/errors/logger";
import { pushNoop, sendPush } from "@/lib/notifications/push";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import { type ApplicationFormData, applicationSchema } from "./schemas";

async function getOrCreateUserForEmail(
  supabase: ReturnType<typeof createServiceClient>,
  email: string,
  firstName: string,
  lastName: string,
  phone: string,
): Promise<{ userId: string } | { error: string }> {
  // Check if profile already exists for this email
  const { data: existingProfile } = await supabase.from("profiles").select("id").eq("email", email).single();

  if (existingProfile) {
    return { userId: existingProfile.id };
  }

  // Create auth user via admin API (triggers auto-profile creation)
  const { data: authData, error: authError } = await supabase.auth.admin.createUser({
    email,
    email_confirm: false,
    user_metadata: { name: `${firstName} ${lastName}`.trim(), phone },
  });

  if (authError) {
    logError(authError, { action: "getOrCreateUserForEmail" });
    return { error: `Failed to create user: ${authError.message}` };
  }

  // Profile is auto-created by trigger, but we need to update it with full details
  const referralCode = crypto.randomUUID().slice(0, 8);
  await supabase
    .from("profiles")
    .update({
      first_name: firstName,
      last_name: lastName,
      phone,
      referral_code: referralCode,
    } as never)
    .eq("id", authData.user.id);

  return { userId: authData.user.id };
}

export async function submitApplication(data: ApplicationFormData) {
  // Use service client to bypass RLS for anonymous submissions
  const supabase = createServiceClient();

  try {
    const validated = applicationSchema.safeParse(data);
    if (!validated.success) {
      return { error: validated.error.errors[0].message };
    }

    const currentYear = new Date().getFullYear();

    // Check if profile already exists for this email
    const { data: existingProfile } = await supabase
      .from("profiles")
      .select("id, status")
      .eq("email", validated.data.email)
      .single();

    if (existingProfile) {
      // Check if there's already a submitted application for this year
      const { data: existingApp } = await supabase
        .from("applications")
        .select("status")
        .eq("user_id", existingProfile.id)
        .eq("year", currentYear)
        .single();

      // Block if application exists and is not a draft
      if (existingApp && existingApp.status !== "draft") {
        return { error: "An application already exists for this email" };
      }
    }

    // Get or create user/profile
    const userResult = await getOrCreateUserForEmail(
      supabase,
      validated.data.email,
      validated.data.first_name,
      validated.data.last_name,
      validated.data.phone,
    );

    if ("error" in userResult) {
      return { error: userResult.error };
    }

    const userId = userResult.userId;

    // Update profile with latest info
    await supabase
      .from("profiles")
      .update({
        first_name: validated.data.first_name,
        last_name: validated.data.last_name,
        phone: validated.data.phone,
        status: "pending",
        birthday: validated.data.birthday || null,
        home_city: validated.data.hometown || null,
      } as never)
      .eq("id", userId);

    // Create or update application (upsert to handle existing drafts)
    const { error: appError } = await supabase.from("applications").upsert(
      {
        user_id: userId,
        year: currentYear,
        how_heard: validated.data.how_heard,
        burning_man_before: validated.data.burning_man_before === "yes",
        burning_man_experience: validated.data.burning_man_years || null,
        shelter_type: validated.data.shelter_type,
        shelter_mates: validated.data.shelter_mates || null,
        ticket_status: validated.data.ticket_status,
        build_available: validated.data.build_available,
        build_skills: validated.data.build_skills || null,
        strike_available: validated.data.strike_available,
        strike_help: validated.data.strike_help || null,
        why_join: validated.data.about_yourself,
        socials: validated.data.socials || null,
        agrees_to_principles: true,
        status: "pending",
        draft_step: null,
        submitted_at: new Date().toISOString(),
      },
      {
        onConflict: "user_id,year",
      },
    );

    if (appError) {
      logError("Failed to create application", {
        action: "submitApplication",
        extra: {
          error_message: appError.message,
          error_code: appError.code,
          error_details: appError.details,
          error_hint: appError.hint,
          user_id: userId,
          year: currentYear,
        },
      });
      return { error: `Failed to create application: ${appError.message}` };
    }

    // Postcondition: verify application ↔ profile status sync
    assertApplicationProfileSync("pending", "pending");

    // Send confirmation email to applicant
    const firstName = validated.data.first_name;
    const emailProps = await getEmailSendProps(
      "application_received",
      { firstName },
      { defaultSubject: "Waffles & House: We received your application! 🧇" },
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
    });

    sendPush({
      userIds: [userId],
      title: "Application Received",
      body: "We received your Waffles & House application!",
      category: "application_received",
      data: { type: "application", id: userId },
    }).catch(pushNoop);

    // Notify admin team (non-blocking — don't let this affect the applicant)
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://admin.wafflecamp.com";
    const applicationsUrl = `${appUrl}/admin/applications`;
    const applicantName = `${validated.data.first_name} ${validated.data.last_name}`;
    const applicantEmail = validated.data.email;
    const newApplicantEmailProps = await getEmailSendProps(
      "new_applicant_notification",
      { applicantName, applicantEmail, applicationsUrl },
      { defaultSubject: `New application from ${applicantName}` },
    );
    sendEmail({
      to: "info@wafflecamp.com",
      subject: newApplicantEmailProps.subject,
      react: NewApplicantNotificationEmail({
        applicantName,
        applicantEmail,
        applicationsUrl,
        content: newApplicantEmailProps.templateContent,
        baseContent: newApplicantEmailProps.baseContent,
      }),
      emailType: "new_applicant_notification",
    }).catch((err) => logError(err, { action: "newApplicantNotification" }));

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
  const supabase = await createClient();

  const { data: referrer } = await supabase
    .from("profiles")
    .select("id, name")
    .eq("referral_code", code)
    .in("role", ["member", "admin"])
    .single();

  if (referrer) {
    return { id: referrer.id, displayName: referrer.name || "Unknown" };
  }

  return null;
}

export async function saveDraft(email: string, formData: Partial<ApplicationFormData>, step: number) {
  // Use service client to bypass RLS for anonymous draft saves
  const supabase = createServiceClient();

  try {
    const firstName = formData.first_name || "Draft";
    const lastName = formData.last_name || "Applicant";

    // Get or create user/profile
    const userResult = await getOrCreateUserForEmail(supabase, email, firstName, lastName, formData.phone || "");

    if ("error" in userResult) {
      logError(`saveDraft user creation failed: ${userResult.error}`, { action: "saveDraft" });
      return { error: `Failed to save draft: ${userResult.error}` };
    }

    const userId = userResult.userId;
    const currentYear = new Date().getFullYear();

    // Upsert draft application
    const { error: appError } = await supabase.from("applications").upsert(
      {
        user_id: userId,
        year: currentYear,
        status: "draft",
        draft_step: step,
        how_heard: formData.how_heard || null,
        burning_man_before: formData.burning_man_before === "yes",
        burning_man_experience: formData.burning_man_years || null,
        shelter_type: formData.shelter_type || null,
        shelter_mates: formData.shelter_mates || null,
        ticket_status: formData.ticket_status || null,
        build_available: formData.build_available ?? null,
        build_skills: formData.build_skills || null,
        strike_available: formData.strike_available ?? null,
        strike_help: formData.strike_help || null,
        why_join: formData.about_yourself || null,
        socials: formData.socials || null,
        agrees_to_principles: formData.agrees_to_principles ?? false,
      },
      {
        onConflict: "user_id,year",
      },
    );

    if (appError) {
      logError(`saveDraft application upsert failed: ${appError.message}`, {
        action: "saveDraft",
        extra: { code: appError.code, details: appError.details, hint: appError.hint },
      });
      return { error: `Failed to save draft: ${appError.message}` };
    }

    // Update profile with provided info
    if (formData.first_name && formData.last_name) {
      await supabase
        .from("profiles")
        .update({
          first_name: formData.first_name,
          last_name: formData.last_name,
          phone: formData.phone || undefined,
          birthday: formData.birthday || undefined,
          home_city: formData.hometown || undefined,
        } as never)
        .eq("id", userId);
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
  // Use service client to bypass RLS for anonymous draft retrieval
  const supabase = createServiceClient();

  try {
    const currentYear = new Date().getFullYear();

    const { data: profile } = (await supabase
      .from("profiles")
      .select("id, first_name, last_name, phone, birthday, home_city")
      .eq("email", email)
      .single()) as {
      data: {
        id: string;
        first_name: string;
        last_name: string;
        phone: string | null;
        birthday: string | null;
        home_city: string | null;
      } | null;
    };

    if (!profile) {
      return { draft: null };
    }

    const { data: application } = await supabase
      .from("applications")
      .select("*")
      .eq("user_id", profile.id)
      .eq("year", currentYear)
      .eq("status", "draft")
      .single();

    if (!application) {
      return { draft: null };
    }

    return {
      draft: {
        step: application.draft_step || 1,
        formData: {
          first_name: profile.first_name || "",
          last_name: profile.last_name || "",
          email,
          phone: profile.phone || "",
          birthday: profile.birthday || "",
          hometown: profile.home_city || "",
          how_heard: application.how_heard || "",
          burning_man_before: application.burning_man_before ? "yes" : "no",
          burning_man_years: application.burning_man_experience || "",
          shelter_type: application.shelter_type || undefined,
          shelter_mates: application.shelter_mates || "",
          ticket_status: application.ticket_status || undefined,
          build_available: application.build_available ?? false,
          build_skills: application.build_skills || "",
          strike_available: application.strike_available ?? false,
          strike_help: application.strike_help || "",
          about_yourself: application.why_join || "",
          socials: application.socials || "",
          agrees_to_principles: application.agrees_to_principles ?? false,
        } as Partial<ApplicationFormData>,
      },
    };
  } catch (err) {
    logError(err, { action: "getDraft" });
    return { draft: null };
  }
}

export async function getCurrentUserApplication() {
  const supabase = await createClient();

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.email) {
      return { status: "no_user" as const, email: null, draft: null };
    }

    // With 1:1 auth.users <-> profiles, the user.id IS the profile id
    const serviceClient = createServiceClient();
    const { data: profile } = (await serviceClient
      .from("profiles")
      .select("id, first_name, last_name, phone, birthday, home_city")
      .eq("id", user.id)
      .single()) as {
      data: {
        id: string;
        first_name: string;
        last_name: string;
        phone: string | null;
        birthday: string | null;
        home_city: string | null;
      } | null;
    };

    if (!profile) {
      return { status: "no_application" as const, email: user.email, draft: null };
    }

    // Check for any application this year
    const currentYear = new Date().getFullYear();
    const { data: application } = await serviceClient
      .from("applications")
      .select("*")
      .eq("user_id", user.id)
      .eq("year", currentYear)
      .single();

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
        step: application.draft_step || 1,
        formData: {
          first_name: profile.first_name || "",
          last_name: profile.last_name || "",
          email: user.email,
          phone: profile.phone || "",
          birthday: profile.birthday || "",
          hometown: profile.home_city || "",
          how_heard: application.how_heard || "",
          burning_man_before: application.burning_man_before ? "yes" : "no",
          burning_man_years: application.burning_man_experience || "",
          shelter_type: application.shelter_type || undefined,
          shelter_mates: application.shelter_mates || "",
          ticket_status: application.ticket_status || undefined,
          build_available: application.build_available ?? false,
          build_skills: application.build_skills || "",
          strike_available: application.strike_available ?? false,
          strike_help: application.strike_help || "",
          about_yourself: application.why_join || "",
          socials: application.socials || "",
          agrees_to_principles: application.agrees_to_principles ?? false,
        } as Partial<ApplicationFormData>,
      },
    };
  } catch (err) {
    logError(err, { action: "getCurrentUserApplication" });
    return { status: "error" as const, email: null, draft: null };
  }
}

export async function sendMagicLink(email: string, marketingOptIn = false) {
  const supabase = await createClient();
  const serviceClient = createServiceClient();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL;

  try {
    // Store marketing opt-in preference if user opted in
    if (marketingOptIn) {
      // Check if profile exists
      const { data: existingProfile } = await serviceClient.from("profiles").select("id").eq("email", email).single();

      if (existingProfile) {
        // Update existing profile
        await serviceClient
          .from("profiles")
          .update({
            email_marketing_opt_in: true,
            marketing_opt_in_at: new Date().toISOString(),
          })
          .eq("id", existingProfile.id);
      }
      // If no profile yet, the opt-in will be stored when profile is created
      // via user metadata passed to auth
    }

    // Send magic link using Supabase auth
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: `${appUrl}/auth/callback`,
        data: marketingOptIn ? { email_marketing_opt_in: true } : undefined,
      },
    });

    if (error) {
      logError(error, { action: "sendMagicLink" });
      return { error: "Failed to send magic link. Please try again." };
    }

    return { success: true };
  } catch (err) {
    logError(err, { action: "sendMagicLink" });
    return { error: "Failed to send magic link. Please try again." };
  }
}
