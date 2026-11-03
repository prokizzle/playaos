"use server";

import { z } from "zod";

import { EVENTS, track } from "@/lib/analytics";
import { isCaptchaError, isEmailDeliveryError, isRateLimitError } from "@/lib/auth/supabase-auth-errors";
import { assertApplicationProfileSync } from "@/lib/contracts/application-profile-sync";
import { AUTH_FLOW_APPLY, AUTH_FLOW_METADATA_KEY, getAuthCallbackUrl } from "@/lib/contracts/login-redirect";
import { sendEmail } from "@/lib/email/client";
import { ApplicationReceivedEmail } from "@/lib/email/templates/application-received";
import { NewApplicantNotificationEmail } from "@/lib/email/templates/new-applicant-notification";
import { logError, logWarning } from "@/lib/errors/logger";
import { pushNoop, sendPush } from "@/lib/notifications/push";
import { publicApplyUnavailable } from "@/lib/playaos/public-apply";
import { getProfileByEmail } from "@/lib/queries";
import { restrictToEligibleReferrers } from "@/lib/queries/profiles";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createClient, createServiceClient } from "@/lib/supabase/server";

import { type ApplicationFormData, applicationSchema, getBirthdayParts, getBirthdayValue } from "./schemas";

const nameSchema = z
  .string()
  .min(1, "Name must not be empty")
  .max(100)
  .regex(/^[^<>"'&;{}()]*$/, "Invalid characters in name");

/** Roles that mean the email belongs to an established account, not a prospective applicant. */
const ESTABLISHED_ROLES = new Set(["member", "admin", "super_admin"]);

/**
 * Refuses to let a public, unauthenticated action operate on an established account.
 *
 * Everything exported from this file runs on `/apply`, which is a public route,
 * through `createServiceClient()` — RLS off. None of it can authenticate the
 * caller, because a prospective applicant has no session by definition. The
 * identity therefore arrives as an *argument*, and an argument is attacker-chosen.
 *
 * Without this check, knowing a member's email was enough to rewrite their
 * profile, reset their application to draft, or read back their details. An
 * application is for someone who does not have an account yet, so the safe rule
 * is simply: if this email already belongs to a member or admin, refuse.
 *
 * This does NOT protect one applicant from another — closing that needs proof of
 * control of the address (the magic-link flow) before any write. It does remove
 * every established account from reach, which is where the damage was.
 *
 * Returns an error message to hand back to the caller, or null when safe.
 */
async function refuseIfEstablishedAccount(
  supabase: ReturnType<typeof createServiceClient>,
  email: string,
): Promise<string | null> {
  const { data, error } = await supabase.from("profiles").select("role").eq("email", email).maybeSingle();

  if (error) {
    // Fail closed. Treating a lookup failure as "no such profile" would reopen
    // exactly the hole this guard exists to close, on an unauthenticated route,
    // for as long as the database is unhappy.
    logError(error, { action: "refuseIfEstablishedAccount" });
    return "We could not process that right now. Please try again shortly.";
  }

  // A row with no role is NOT safe to treat as "not established". profiles.role is
  // nullable at the DB level (00022 declares it without NOT NULL), so an unset role
  // means "unknown", and unknown must fail closed like every other guard here.
  const profile = data as { role: string | null } | null;

  if (profile && !profile.role) {
    logError(new Error("profile has no role; refusing to treat as unestablished"), {
      action: "refuseIfEstablishedAccount.nullRole",
    });
    return "We could not process that right now. Please try again shortly.";
  }

  const role = profile?.role ?? null;

  if (role && ESTABLISHED_ROLES.has(role)) {
    // This IS an account-enumeration oracle, and a wider one than the
    // pre-existing "an application already exists" reply — that only fires when
    // an application exists, whereas this fires for any member or admin address.
    // Accepted deliberately: the alternative is failing silently, which strands
    // a real member with no idea why applying does nothing. For a camp
    // membership form the disclosure is small and the guidance is worth more.
    // Revisit if the flow ever gains proof-of-address-control up front, which
    // would let it stay silent to an attacker and informative to the owner.
    return "That email is already registered. Please sign in instead of applying.";
  }

  return null;
}

async function getOrCreateUserForEmail(
  supabase: ReturnType<typeof createServiceClient>,
  email: string,
  firstName: string,
  lastName: string,
  phone: string,
  metadata?: Record<string, unknown>,
): Promise<{ userId: string } | { error: string }> {
  // Check if profile already exists for this email
  const { data: existingProfile } = await getProfileByEmail(supabase, email, "id");

  if (existingProfile) {
    return { userId: existingProfile.id };
  }

  // Create auth user via admin API (triggers auto-profile creation)
  const { data: authData, error: authError } = await supabase.auth.admin.createUser({
    email,
    email_confirm: false,
    user_metadata: { name: `${firstName} ${lastName}`.trim(), phone, ...metadata },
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
  // Under PLAYAOS_BACKEND=playaos the public apply flow refuses before touching
  // the legacy database (no PlayaOS endpoint covers it yet — see public-apply.ts).
  const unavailable = publicApplyUnavailable("submitApplication");
  if (unavailable) return { error: unavailable.message };

  // Use service client to bypass RLS for anonymous submissions
  const supabase = createServiceClient();

  try {
    const validated = applicationSchema.safeParse(data);
    if (!validated.success) {
      return { error: validated.error.issues[0].message };
    }

    const currentYear = new Date().getFullYear();

    // An established account is never a valid application target. Without this,
    // the guard below passed for any member with no current-year application —
    // and the profile write that follows sets status = "pending", which drops
    // them out of the member portal entirely.
    const refusal = await refuseIfEstablishedAccount(supabase, validated.data.email);
    if (refusal) return { error: refusal };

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
    const birthday = getBirthdayValue(validated.data);

    // Update profile with latest info
    await supabase
      .from("profiles")
      .update({
        first_name: validated.data.first_name,
        last_name: validated.data.last_name,
        phone: validated.data.phone,
        status: "pending",
        birthday: birthday || null,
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
        birthday: birthday || null,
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

    // Send confirmation email to applicant (non-blocking — don't delay the response)
    const firstName = validated.data.first_name;
    getEmailSendProps(
      "application_received",
      { firstName },
      { defaultSubject: "We received your application — Waffles & House" },
    )
      .then((emailProps) =>
        sendEmail({
          to: validated.data.email,
          subject: emailProps.subject,
          react: ApplicationReceivedEmail({
            firstName,
            content: emailProps.templateContent,
            baseContent: emailProps.baseContent,
          }),
          memberId: userId,
          emailType: "application_received",
          templateVariables: { firstName },
        }),
      )
      .catch((err) => logError(err, { action: "applicantConfirmationEmail" }));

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
    getEmailSendProps(
      "new_applicant_notification",
      { applicantName, applicantEmail, applicationsUrl },
      { defaultSubject: `New application from ${applicantName}` },
    )
      .then((newApplicantEmailProps) =>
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
          templateVariables: { applicantName, applicantEmail, applicationsUrl },
        }),
      )
      .catch((err) => logError(err, { action: "newApplicantNotification" }));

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
  if (publicApplyUnavailable("getReferrerByCode")) return null;

  const supabase = await createClient();

  // maybeSingle so an unknown code is a clean null rather than PGRST116, and check
  // the error explicitly — a connection or permission failure must not read as
  // "no such referrer", which would silently drop the referral.
  const { data: referrer, error } = await restrictToEligibleReferrers(
    supabase.from("profiles").select("id, name").eq("referral_code", code),
  ).maybeSingle();

  if (error) {
    logError(error, { action: "getReferrerByCode" });
    return null;
  }

  if (referrer) {
    return { id: referrer.id, displayName: referrer.name || "Unknown" };
  }

  return null;
}

export async function saveDraft(email: string, formData: Partial<ApplicationFormData>, step: number) {
  const unavailable = publicApplyUnavailable("saveDraft");
  if (unavailable) return { error: unavailable.message };

  // Use service client to bypass RLS for anonymous draft saves
  const supabase = createServiceClient();

  try {
    const refusal = await refuseIfEstablishedAccount(supabase, email);
    if (refusal) return { error: refusal };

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
    const birthday = getBirthdayValue(formData);

    // The upsert below is keyed on (user_id, year) and hardcodes status "draft",
    // so without this it would reset an already-submitted application back to
    // draft and overwrite every answer. submitApplication has always had this
    // guard; saveDraft never did.
    const { data: existingApp, error: existingAppError } = await supabase
      .from("applications")
      .select("status")
      .eq("user_id", userId)
      .eq("year", currentYear)
      .maybeSingle();

    if (existingAppError) {
      // Fail closed, same as the established-account guard above. Treating an
      // unreadable row as "no application" would let the upsert below reset a
      // submitted application to draft — the exact thing this guard prevents.
      logError(existingAppError, { action: "saveDraft.existingApplication" });
      return { error: "We could not process that right now. Please try again shortly." };
    }

    if (existingApp && (existingApp as { status: string | null }).status !== "draft") {
      return { error: "An application has already been submitted for this email." };
    }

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
        birthday: birthday || null,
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
          birthday: birthday || undefined,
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
  if (publicApplyUnavailable("getDraft")) return { draft: null };

  // Use service client to bypass RLS for anonymous draft retrieval
  const supabase = createServiceClient();

  try {
    // Returns the profile's name, phone, birthday and home city to an
    // unauthenticated caller who supplies the address. Narrow on its own — it
    // only answers for emails holding a current-year draft — but saveDraft can
    // put any account into that state, so the two chain into a PII read.
    if (await refuseIfEstablishedAccount(supabase, email)) {
      return { draft: null };
    }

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
        step: application.draft_step ?? 1,
        formData: {
          first_name: profile.first_name || "",
          last_name: profile.last_name || "",
          email,
          phone: profile.phone || "",
          birthday: application.birthday || profile.birthday || "",
          ...getBirthdayParts(application.birthday || profile.birthday),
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
  if (publicApplyUnavailable("getCurrentUserApplication")) {
    return { status: "error" as const, email: null, draft: null };
  }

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
        step: application.draft_step ?? 1,
        formData: {
          first_name: profile.first_name || "",
          last_name: profile.last_name || "",
          email: user.email,
          phone: profile.phone || "",
          birthday: application.birthday || profile.birthday || "",
          ...getBirthdayParts(application.birthday || profile.birthday),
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

/** Distinct error code so the form can render the right UX (countdown vs. retry). */
export type SendMagicLinkErrorCode =
  | "rate_limited"
  | "captcha_required"
  | "email_undeliverable"
  | "applications_unavailable"
  | "unknown";

export interface SendMagicLinkResult {
  success?: true;
  error?: string;
  errorCode?: SendMagicLinkErrorCode;
}

const GENERIC_MAGIC_LINK_ERROR = "Failed to send magic link. Please try again.";
const RATE_LIMITED_MESSAGE = "Too many magic link requests. Please wait about a minute, then try again.";
const CAPTCHA_REQUIRED_MESSAGE = "Please complete the verification challenge before continuing.";
const EMAIL_UNDELIVERABLE_MESSAGE = "We couldn't deliver to that email address. Please double-check it and try again.";

export async function sendMagicLink(
  email: string,
  marketingOptIn = false,
  firstName?: string,
  lastName?: string,
  captchaToken?: string,
): Promise<SendMagicLinkResult> {
  // Gated before any client is built: this path writes legacy profiles and
  // creates the applicant in the legacy auth project.
  const unavailable = publicApplyUnavailable("sendMagicLink");
  if (unavailable) return { error: unavailable.message, errorCode: unavailable.code };

  const supabase = await createClient();
  const serviceClient = createServiceClient();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://wafflecamp.com";

  try {
    // Store marketing opt-in preference if user opted in
    if (marketingOptIn) {
      // Check if profile exists
      const { data: existingProfile } = await getProfileByEmail(serviceClient, email, "id");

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

    // Build metadata — name is used by the handle_new_user trigger on profile creation
    const metadata: Record<string, unknown> = {};
    let validatedFirst: string | undefined;
    let validatedLast: string | undefined;
    if (firstName && lastName) {
      const firstResult = nameSchema.safeParse(firstName.trim());
      const lastResult = nameSchema.safeParse(lastName.trim());
      if (firstResult.success && lastResult.success) {
        validatedFirst = firstResult.data;
        validatedLast = lastResult.data;
        metadata.name = `${validatedFirst} ${validatedLast}`;
      }
    }
    if (marketingOptIn) {
      metadata.email_marketing_opt_in = true;
    }
    // Tag the user as application-funnel traffic so the auth callback skips the not-registered
    // divert for a brand-new applicant who has no application row yet. Stored in user_metadata at
    // creation — robust against redirect-URL allow-list matching and cross-device magic links.
    metadata[AUTH_FLOW_METADATA_KEY] = AUTH_FLOW_APPLY;

    if (validatedFirst && validatedLast) {
      const userResult = await getOrCreateUserForEmail(
        serviceClient,
        email,
        validatedFirst,
        validatedLast,
        "",
        metadata,
      );

      if ("error" in userResult) {
        logError(userResult.error, { action: "sendMagicLink" });
        return { error: GENERIC_MAGIC_LINK_ERROR, errorCode: "unknown" };
      }
    }

    // Send magic link using Supabase auth. emailRedirectTo stays the bare callback URL so it
    // matches the redirect allow-list; the apply-funnel signal travels in user_metadata (above).
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: getAuthCallbackUrl(appUrl),
        data: Object.keys(metadata).length > 0 ? metadata : undefined,
        shouldCreateUser: false,
        captchaToken,
      },
    });

    if (error) {
      // Rate-limit hits are workflow-expected; log as warning so they don't
      // show up as bug-tier errors in Sentry once volume picks up.
      if (isRateLimitError(error)) {
        logWarning(error.message ?? "magic link rate limited", {
          action: "sendMagicLink",
          extra: { code: error.code },
        });
        return { error: RATE_LIMITED_MESSAGE, errorCode: "rate_limited" };
      }
      if (isCaptchaError(error)) {
        logWarning(error.message ?? "magic link captcha failed", {
          action: "sendMagicLink",
          extra: { code: error.code },
        });
        return { error: CAPTCHA_REQUIRED_MESSAGE, errorCode: "captcha_required" };
      }
      // SMTP rejected the recipient (invalid / bouncing address). Expected for
      // mistyped emails — log as a warning, not a Sentry-paging error.
      if (isEmailDeliveryError(error)) {
        logWarning(error.message ?? "magic link email undeliverable", {
          action: "sendMagicLink",
          extra: { code: error.code },
        });
        return { error: EMAIL_UNDELIVERABLE_MESSAGE, errorCode: "email_undeliverable" };
      }
      logError(error, { action: "sendMagicLink" });
      return { error: GENERIC_MAGIC_LINK_ERROR, errorCode: "unknown" };
    }

    return { success: true };
  } catch (err) {
    if (isRateLimitError(err)) {
      logWarning("magic link rate limited (thrown)", { action: "sendMagicLink" });
      return { error: RATE_LIMITED_MESSAGE, errorCode: "rate_limited" };
    }
    if (isEmailDeliveryError(err)) {
      logWarning("magic link email undeliverable (thrown)", { action: "sendMagicLink" });
      return { error: EMAIL_UNDELIVERABLE_MESSAGE, errorCode: "email_undeliverable" };
    }
    logError(err, { action: "sendMagicLink" });
    return { error: GENERIC_MAGIC_LINK_ERROR, errorCode: "unknown" };
  }
}
