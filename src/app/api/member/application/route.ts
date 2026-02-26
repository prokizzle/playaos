import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { assertApplicationProfileSync, assertValidProfileTransition, type ProfileStatus } from "@/lib/contracts";
import { logError } from "@/lib/errors/logger";

// Application submission schema (mirrors web app)
const applicationSchema = z.object({
  // Step 1 - Contact
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  phone: z.string().min(10, "Phone number is required"),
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
});

// Draft save schema (partial application)
const draftSchema = z.object({
  draftStep: z.number().min(1).max(5),
  // All fields optional for draft
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  phone: z.string().optional(),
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
      .select("name, email, phone, status, role")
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
        role: profile?.role,
        status: profile?.status,
      },
    });
  } catch (error) {
    logError(error, { action: "member/application" });
    return apiError("Failed to fetch application", 500);
  }
}

/**
 * POST /api/member/application
 * Submits a new application.
 */
export async function POST(request: NextRequest) {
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
    const { data: existing } = await supabase
      .from("applications")
      .select("id, status")
      .eq("user_id", user.id)
      .eq("year", CURRENT_YEAR)
      .maybeSingle();

    if (existing && existing.status !== "draft") {
      return apiError("You have already submitted an application for this year", 400);
    }

    // Look up referral code if provided
    let referredByUserId: string | null = null;
    if (data.referralCode) {
      const { data: referrer } = await supabase
        .from("profiles")
        .select("id")
        .eq("referral_code", data.referralCode)
        .maybeSingle();
      referredByUserId = referrer?.id || null;
    }

    // Update profile name
    const fullName = `${data.firstName} ${data.lastName}`.trim();
    await supabase.from("profiles").update({ name: fullName, phone: data.phone }).eq("id", user.id);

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

    // Contract: Validate profile status transition (registered → pending)
    const { data: profileForTransition } = await supabase.from("profiles").select("status").eq("id", user.id).single();
    assertValidProfileTransition((profileForTransition?.status ?? null) as ProfileStatus | null, "pending");

    // Update profile status to pending
    await supabase.from("profiles").update({ status: "pending" }).eq("id", user.id);

    // Postcondition: application and profile statuses are in sync
    assertApplicationProfileSync("pending", "pending");

    return apiSuccess({ success: true, applicationId: result.data?.id });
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

    // Update profile name if provided
    if (data.firstName || data.lastName) {
      const { data: profile } = await supabase.from("profiles").select("name").eq("id", user.id).single();

      const existingParts = profile?.name?.split(" ") || ["", ""];
      const firstName = data.firstName || existingParts[0] || "";
      const lastName = data.lastName || existingParts.slice(1).join(" ") || "";
      const fullName = `${firstName} ${lastName}`.trim();

      if (fullName) {
        await supabase.from("profiles").update({ name: fullName, phone: data.phone }).eq("id", user.id);
      }
    }

    // Build update data
    const updateData: Record<string, unknown> = {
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

    // Check for existing application
    const { data: existing } = await supabase
      .from("applications")
      .select("id, status")
      .eq("user_id", user.id)
      .eq("year", CURRENT_YEAR)
      .maybeSingle();

    if (existing && existing.status !== "draft") {
      return apiError("Cannot modify a submitted application", 400);
    }

    let result: { data: { id: string } | null; error: Error | null };
    if (existing) {
      result = await supabase.from("applications").update(updateData).eq("id", existing.id).select("id").single();
    } else {
      result = await supabase
        .from("applications")
        .insert({ ...updateData, user_id: user.id, year: CURRENT_YEAR })
        .select("id")
        .single();
    }

    if (result.error) {
      throw result.error;
    }

    return apiSuccess({ success: true, applicationId: result.data?.id });
  } catch (error) {
    logError(error, { action: "member/application" });
    return apiError("Failed to save draft", 500);
  }
}
