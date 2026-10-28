import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { assertApplicationProfileSync, assertValidProfileTransition, type ProfileStatus } from "@/lib/contracts";
import { isFutureIsoDate, isRealIsoDate } from "@/lib/dates";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";
import { getProfileById } from "@/lib/queries";
import { restrictToEligibleReferrers } from "@/lib/queries/profiles";
import { createServiceClient } from "@/lib/supabase/server";
import type { TablesUpdate } from "@/types/database";

type ApplicationUpdate = TablesUpdate<"applications">;
type ProfileUpdate = TablesUpdate<"profiles">;

const optionalBirthdaySchema = z
  .union([z.string(), z.null()])
  .optional()
  .superRefine((value, ctx) => {
    if (value === undefined || value === null || value === "") return;

    if (!isRealIsoDate(value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Birthday must be a real date (YYYY-MM-DD)" });
      return;
    }

    if (isFutureIsoDate(value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Birthday must be in the past" });
    }
  })
  .transform((value) => (value === "" ? null : value));

// Application submission schema (mirrors web app)
const applicationSchema = z.object({
  // Step 1 - Contact
  firstName: z.string().trim().min(1, "First name is required"),
  lastName: z.string().trim().min(1, "Last name is required"),
  phone: z.string().min(10, "Phone number is required"),
  birthday: optionalBirthdaySchema,
  referralCode: z.string().optional().nullable(),
  // Step 2 - Connection
  howHeard: z.string().min(1, "Please tell us how you heard about us"),
  burningManBefore: z.enum(["yes", "no"]),
  // Step 3 - Logistics
  shelterType: z.enum(["joining_rv", "bringing_rv", "shiftpod_tent", "car", "truck", "van"]),
  shelterMates: z.string().optional().nullable(),
  ticketStatus: z.enum(["looking", "have_ticket"]),
  // Step 4 - Participation
  buildAvailable: z.boolean(),
  buildArrival: z.string().optional().nullable(),
  buildSkills: z.string().optional().nullable(),
  strikeAvailable: z.boolean(),
  strikeDeparture: z.string().optional().nullable(),
  strikeHelp: z.string().optional().nullable(),
  // Step 5 - About
  aboutYourself: z.string().min(50, "Please write at least 50 characters about yourself"),
  agreesToPrinciples: z.literal(true, { errorMap: () => ({ message: "You must agree to the 10 Principles" }) }),
  // Optional — captured by the mobile applicant wizard's Step 1 (Basics).
  // Normalized to one of MAJOR_METROS at the client; stored on profiles.home_city.
  homeCity: z.string().trim().min(1, "Home city cannot be empty").optional().nullable(),
});

// Draft save schema (partial application)
const draftSchema = z.object({
  // .max(6) supports the mobile wizard's 6-step model (Basics → Story → Background → Camp →
  // Contribute → Review). Older 5-step web flow still passes 1..5.
  draftStep: z.number().int().min(0).max(6),
  // All fields optional for draft
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  phone: z.string().optional(),
  birthday: optionalBirthdaySchema,
  homeCity: z.string().trim().min(1, "Home city cannot be empty").optional().nullable(),
  referralCode: z.string().optional().nullable(),
  howHeard: z.string().optional(),
  burningManBefore: z.enum(["yes", "no"]).optional(),
  shelterType: z.enum(["joining_rv", "bringing_rv", "shiftpod_tent", "car", "truck", "van"]).optional(),
  shelterMates: z.string().optional().nullable(),
  ticketStatus: z.enum(["looking", "have_ticket"]).optional(),
  buildAvailable: z.boolean().optional(),
  buildArrival: z.string().optional().nullable(),
  buildSkills: z.string().optional().nullable(),
  strikeAvailable: z.boolean().optional(),
  strikeDeparture: z.string().optional().nullable(),
  strikeHelp: z.string().optional().nullable(),
  aboutYourself: z.string().optional(),
  agreesToPrinciples: z.boolean().optional(),
});

const CURRENT_YEAR = new Date().getFullYear();

/**
 * GET /api/member/application
 * Returns the user's current application and status.
 */
export async function GET(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, false, false, "account");
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    // Get current year's application
    const { data: application, error: appError } = await supabase
      .from("applications")
      .select(
        `
        id,
        status,
        draft_step,
        submitted_at,
        how_heard,
        burning_man_before,
        shelter_type,
        shelter_mates,
        ticket_status,
        build_available,
        build_arrival,
        build_skills,
        birthday,
        strike_available,
        strike_departure,
        strike_help,
        why_join,
        agrees_to_principles,
        interview_scheduled_at,
        interviewed_at,
        decision,
        rejection_reason,
        year
      `,
      )
      .eq("user_id", user.id)
      .eq("year", CURRENT_YEAR)
      .maybeSingle();

    if (appError) {
      throw appError;
    }

    // Get profile for name info
    const { data: profile } = await supabase
      .from("profiles")
      .select("name, email, phone, birthday, home_city, status, role")
      .eq("id", user.id)
      .single();

    // Parse name into first/last if available
    const nameParts = profile?.name?.split(" ") || [];
    const firstName = nameParts[0] || "";
    const lastName = nameParts.slice(1).join(" ") || "";

    if (!application) {
      // No application yet - return empty state with profile data
      return apiSuccess({
        hasApplication: false,
        application: null,
        profile: {
          firstName,
          lastName,
          email: profile?.email,
          phone: profile?.phone,
          birthday: profile?.birthday,
          homeCity: profile?.home_city,
          role: profile?.role,
          status: profile?.status,
        },
      });
    }

    // Transform to camelCase for mobile
    return apiSuccess({
      hasApplication: true,
      application: {
        id: application.id,
        status: application.status,
        draftStep: application.draft_step,
        submittedAt: application.submitted_at,
        year: application.year,
        // Form data
        howHeard: application.how_heard,
        burningManBefore: application.burning_man_before ? "yes" : "no",
        shelterType: application.shelter_type,
        shelterMates: application.shelter_mates,
        ticketStatus: application.ticket_status,
        buildAvailable: application.build_available,
        buildArrival: application.build_arrival,
        buildSkills: application.build_skills,
        birthday: application.birthday,
        strikeAvailable: application.strike_available,
        strikeDeparture: application.strike_departure,
        strikeHelp: application.strike_help,
        aboutYourself: application.why_join,
        agreesToPrinciples: application.agrees_to_principles,
        // Interview/decision info
        interviewScheduledAt: application.interview_scheduled_at,
        interviewedAt: application.interviewed_at,
        decision: application.decision,
        rejectionReason: application.rejection_reason,
      },
      profile: {
        firstName,
        lastName,
        email: profile?.email,
        phone: profile?.phone,
        birthday: profile?.birthday,
        homeCity: profile?.home_city,
        role: profile?.role,
        status: profile?.status,
      },
    });
  } catch (error) {
    logError(error, { action: "member/application" });
    return apiError("Failed to fetch application", 500);
  }
}

async function completeApplicationSubmission(userId: string, priorStatus: string, applicationId: string | undefined) {
  // Status is admin-managed; the server applies only the validated transition for the authenticated user.
  const { data: updatedProfile, error: pendingStatusUpdateError } = await createServiceClient()
    .from("profiles")
    .update({ status: "pending" })
    .eq("id", userId)
    .eq("status", priorStatus)
    .select("id")
    .maybeSingle();
  if (pendingStatusUpdateError) {
    throw pendingStatusUpdateError;
  }
  if (!updatedProfile) return apiError("Profile status changed during submission", 409);

  // Postcondition: application and profile statuses are in sync
  assertApplicationProfileSync("pending", "pending");

  return apiSuccess({ success: true, applicationId });
}

/**
 * POST /api/member/application
 * Submits a new application.
 */
export async function POST(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, false, false, "account");
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = applicationSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const data = validated.data;

    // Check for existing application this year
    const { data: existing, error: existingError } = await supabase
      .from("applications")
      .select("id, status")
      .eq("user_id", user.id)
      .eq("year", CURRENT_YEAR)
      .maybeSingle();

    if (existingError) throw existingError;

    const { data: profileForTransition, error: profileError } = await getProfileById(supabase, user.id, "status");
    if (profileError) throw profileError;
    if (!profileForTransition?.status) return apiError("Profile status unavailable", 409);
    const retryPendingApplication = existing?.status === "pending" && profileForTransition.status === "registered";
    if (existing && existing.status !== "draft" && !retryPendingApplication) {
      return apiError("You have already submitted an application for this year", 400);
    }
    assertValidProfileTransition(profileForTransition.status as ProfileStatus, "pending");

    // A failed final profile write must be retryable without rewriting the saved application.
    if (retryPendingApplication) {
      return await completeApplicationSubmission(user.id, profileForTransition.status, existing.id);
    }

    // Look up referral code if provided
    let referredByUserId: string | null = null;
    if (data.referralCode) {
      // Same eligibility rule as the web apply flow and both pickers — otherwise a
      // referral code belonging to an applicant would confer a review boost here.
      const { data: referrer, error: referrerError } = await restrictToEligibleReferrers(
        supabase.from("profiles").select("id").eq("referral_code", data.referralCode),
      ).maybeSingle();

      if (referrerError) {
        logError(referrerError, { action: "POST /api/member/application", extra: { stage: "referral_lookup" } });
      }
      referredByUserId = referrer?.id || null;
    }

    const { error: submittedProfileUpdateError } = await supabase
      .from("profiles")
      .update({
        first_name: data.firstName,
        last_name: data.lastName,
        phone: data.phone,
        ...(data.birthday !== undefined && { birthday: data.birthday }),
        ...(data.homeCity !== undefined && { home_city: data.homeCity }),
      })
      .eq("id", user.id);
    if (submittedProfileUpdateError) {
      throw submittedProfileUpdateError;
    }

    const applicationData = {
      user_id: user.id,
      year: CURRENT_YEAR,
      status: "pending",
      submitted_at: new Date().toISOString(),
      how_heard: data.howHeard,
      burning_man_before: data.burningManBefore === "yes",
      shelter_type: data.shelterType,
      shelter_mates: data.shelterMates,
      ticket_status: data.ticketStatus,
      build_available: data.buildAvailable,
      build_arrival: data.buildArrival,
      build_skills: data.buildSkills,
      strike_available: data.strikeAvailable,
      strike_departure: data.strikeDeparture,
      strike_help: data.strikeHelp,
      why_join: data.aboutYourself,
      agrees_to_principles: data.agreesToPrinciples,
      referred_by_user_id: referredByUserId,
      draft_step: null,
      ...(data.birthday !== undefined && { birthday: data.birthday }),
    };

    let result: { data: { id: string } | null; error: Error | null };
    if (existing) {
      // Update existing draft
      result = await supabase.from("applications").update(applicationData).eq("id", existing.id).select("id").single();
    } else {
      // Create new application
      result = await supabase.from("applications").insert(applicationData).select("id").single();
    }

    if (result.error) {
      throw result.error;
    }

    return await completeApplicationSubmission(user.id, profileForTransition.status, result.data?.id);
  } catch (error) {
    logError(error, { action: "member/application" });
    return apiError("Failed to submit application", 500);
  }
}

/**
 * PATCH /api/member/application
 * Saves application as draft (partial data).
 */
export async function PATCH(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, false, false, "account");
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();
    const validated = draftSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const data = validated.data;

    const buildProfileUpdate = async (): Promise<ProfileUpdate> => {
      const profileUpdate: ProfileUpdate = {};

      const firstName = data.firstName?.trim();
      const lastName = data.lastName?.trim();

      if (data.firstName !== undefined) {
        profileUpdate.first_name = firstName;
      }

      if (data.lastName !== undefined) {
        profileUpdate.last_name = lastName;
      }

      if (data.phone !== undefined) {
        profileUpdate.phone = data.phone;
      }

      if (data.birthday !== undefined) {
        profileUpdate.birthday = data.birthday;
      }

      if (data.homeCity !== undefined) {
        profileUpdate.home_city = data.homeCity;
      }

      return profileUpdate;
    };

    const persistProfileUpdate = async () => {
      const profileUpdate = await buildProfileUpdate();

      if (Object.keys(profileUpdate).length > 0) {
        const { error: profileUpdateError } = await supabase.from("profiles").update(profileUpdate).eq("id", user.id);
        if (profileUpdateError) {
          logError(profileUpdateError, { action: "member/application/profile-draft-update" });
        }
      }
    };

    // Build update data
    const updateData: ApplicationUpdate = {
      draft_step: data.draftStep,
      status: "draft",
      updated_at: new Date().toISOString(),
    };

    if (data.howHeard !== undefined) updateData.how_heard = data.howHeard;
    if (data.burningManBefore !== undefined) updateData.burning_man_before = data.burningManBefore === "yes";
    if (data.shelterType !== undefined) updateData.shelter_type = data.shelterType;
    if (data.shelterMates !== undefined) updateData.shelter_mates = data.shelterMates;
    if (data.ticketStatus !== undefined) updateData.ticket_status = data.ticketStatus;
    if (data.buildAvailable !== undefined) updateData.build_available = data.buildAvailable;
    if (data.buildArrival !== undefined) updateData.build_arrival = data.buildArrival;
    if (data.buildSkills !== undefined) updateData.build_skills = data.buildSkills;
    if (data.strikeAvailable !== undefined) updateData.strike_available = data.strikeAvailable;
    if (data.strikeDeparture !== undefined) updateData.strike_departure = data.strikeDeparture;
    if (data.strikeHelp !== undefined) updateData.strike_help = data.strikeHelp;
    if (data.aboutYourself !== undefined) updateData.why_join = data.aboutYourself;
    if (data.agreesToPrinciples !== undefined) updateData.agrees_to_principles = data.agreesToPrinciples;
    if (data.birthday !== undefined) updateData.birthday = data.birthday;

    // Check for existing application — fast path for already-submitted rows
    const { data: existing } = await supabase
      .from("applications")
      .select("id, status")
      .eq("user_id", user.id)
      .eq("year", CURRENT_YEAR)
      .maybeSingle();

    if (existing && existing.status !== "draft") {
      return apiError("Cannot modify a submitted application", 400);
    }

    const draftRow = { ...updateData, user_id: user.id, year: CURRENT_YEAR, status: "draft" as const };

    if (existing) {
      // Conditional update: only draft rows are writable (avoids reverting a
      // concurrent submission back to draft after the guard SELECT above).
      const result = await supabase
        .from("applications")
        .update(updateData)
        .eq("id", existing.id)
        .eq("status", "draft")
        .select("id")
        .maybeSingle();

      if (result.error) {
        throw result.error;
      }
      if (!result.data) {
        return apiError("Cannot modify a submitted application", 400);
      }

      await persistProfileUpdate();

      return apiSuccess({ success: true, applicationId: result.data.id });
    }

    // No row yet: INSERT first; on unique violation, fall back to the same
    // conditional update (handles concurrent draft saves without 23505 errors).
    const insertResult = await supabase.from("applications").insert(draftRow).select("id").single();

    if (!insertResult.error) {
      await persistProfileUpdate();

      return apiSuccess({ success: true, applicationId: insertResult.data?.id });
    }

    if (insertResult.error.code === "23505") {
      const updateResult = await supabase
        .from("applications")
        .update(updateData)
        .eq("user_id", user.id)
        .eq("year", CURRENT_YEAR)
        .eq("status", "draft")
        .select("id")
        .maybeSingle();

      if (updateResult.error) {
        throw updateResult.error;
      }
      if (!updateResult.data) {
        return apiError("Cannot modify a submitted application", 400);
      }

      await persistProfileUpdate();

      return apiSuccess({ success: true, applicationId: updateResult.data.id });
    }

    throw insertResult.error;
  } catch (error) {
    logError(error, { action: "member/application" });
    return apiError("Failed to save draft", 500);
  }
}

/**
 * PUT /api/member/application
 * Mobile clients historically used PUT for draft saves. Treat as PATCH.
 */
export async function PUT(request: NextRequest) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, false, false, "account");
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  return PATCH(request);
}
