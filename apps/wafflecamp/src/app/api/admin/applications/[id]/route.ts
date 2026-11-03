import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { assertApplicationProfileSync } from "@/lib/contracts";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";
import { legacyMobileHostRequired } from "@/lib/playaos/mobile-host-response";
import { ADMIN_LEVEL_ROLES, getProfileById, hasProfileRole } from "@/lib/queries";
import { upsertCampYear } from "@/lib/queries/camp-years";
import { createServiceClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";

type ApplicationUpdate = Database["public"]["Tables"]["applications"]["Update"];
type ProfileUpdate = Database["public"]["Tables"]["profiles"]["Update"];

const actionSchema = z.object({
  action: z.enum(["approve", "reject", "waitlist", "send_interview_invite", "mark_interviewed", "add_note"]),
  note: z.string().optional(),
  rejectionReason: z.string().optional(),
});

/**
 * GET /api/admin/applications/[id]
 * Returns detailed application info for admin review.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, true);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    // Verify user is admin
    const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
    if (!isAdmin) return apiError("Admin access required", 403);

    const { id } = await params;

    const { data: application, error: appError } = await supabase
      .from("applications")
      .select(
        `
        *,
        user:profiles!applications_user_id_fkey(id, name, email, phone, profile_photo_path),
        referrer:profiles!applications_referred_by_user_id_fkey(id, name),
        interviewer:profiles!applications_assigned_interviewer_id_fkey(id, name)
      `,
      )
      .eq("id", id)
      .single();

    if (appError || !application) {
      return apiError("Application not found", 404);
    }

    const appUser = application.user as {
      id: string;
      name?: string;
      email?: string;
      phone?: string;
      profile_photo_path?: string;
    } | null;
    const referrer = application.referrer as { id: string; name?: string } | null;
    const interviewer = application.interviewer as { id: string; name?: string } | null;

    return apiSuccess({
      id: application.id,
      status: application.status,
      submittedAt: application.submitted_at,
      year: application.year,
      // Applicant info
      applicant: {
        id: appUser?.id,
        name: appUser?.name,
        email: appUser?.email,
        phone: appUser?.phone,
        profilePhotoUrl: appUser?.profile_photo_path,
      },
      // Application details
      howHeard: application.how_heard,
      burningManBefore: application.burning_man_before,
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
      // Interview info
      interviewScheduledAt: application.interview_scheduled_at,
      interviewedAt: application.interviewed_at,
      interviewer: interviewer ? { id: interviewer.id, name: interviewer.name } : null,
      interviewerNotes: application.interviewer_notes,
      redFlags: application.interview_red_flags,
      // Decision info
      decision: application.decision,
      rejectionReason: application.rejection_reason,
      decisionMadeAt: application.decision_made_at,
      // Referral
      referredBy: referrer ? { id: referrer.id, name: referrer.name } : null,
    });
  } catch (error) {
    logError(error, { action: "admin/applications/[id]" });
    return apiError("Failed to fetch application", 500);
  }
}

/**
 * POST /api/admin/applications/[id]
 * Perform an action on an application (approve, reject, etc.)
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (globalBackend() === "playaos") {
    const auth = await authenticatePlayaosApi(request, true);
    if (auth instanceof Response) return auth;
    return legacyMobileHostRequired();
  }
  const { user, supabase, error } = await getAuthenticatedUser(request);

  if (error || !user || !supabase) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    // Verify user is admin
    const { data: adminProfile } = await getProfileById(supabase, user.id, "role, name");

    if (!adminProfile?.role || !(ADMIN_LEVEL_ROLES as readonly string[]).includes(adminProfile.role)) {
      return apiError("Admin access required", 403);
    }

    const { id } = await params;
    const body = await request.json();
    const validated = actionSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { action, note, rejectionReason } = validated.data;

    // Get current application
    const { data: application, error: appError } = await supabase
      .from("applications")
      .select("id, status, user_id, interviewer_notes")
      .eq("id", id)
      .single();

    if (appError || !application) {
      return apiError("Application not found", 404);
    }

    const now = new Date().toISOString();
    let updateData: ApplicationUpdate = {};
    let profileUpdate: ProfileUpdate = {};

    switch (action) {
      case "approve":
        updateData = {
          status: "approved",
          decision: "approved",
          decision_made_at: now,
          decision_made_by_user_id: user.id,
        };
        profileUpdate = { status: "active", role: "member" };
        break;

      case "reject":
        if (!rejectionReason) {
          return apiError("Rejection reason is required", 400);
        }
        updateData = {
          status: "rejected",
          decision: "rejected",
          rejection_reason: rejectionReason,
          decision_made_at: now,
          decision_made_by_user_id: user.id,
        };
        profileUpdate = { status: "rejected" };
        break;

      case "waitlist":
        updateData = {
          status: "waitlisted",
          decision: "waitlisted",
          decision_made_at: now,
          decision_made_by_user_id: user.id,
        };
        profileUpdate = { status: "waitlisted" };
        break;

      case "send_interview_invite":
        updateData = {
          status: "invite_sent",
          assigned_interviewer_id: user.id,
        };
        profileUpdate = { status: "invite_sent" };
        break;

      case "mark_interviewed":
        updateData = {
          status: "interviewed",
          interviewed_at: now,
        };
        profileUpdate = { status: "interviewed" };
        break;

      case "add_note": {
        if (!note) {
          return apiError("Note is required", 400);
        }
        const existingNotes = (application.interviewer_notes as Array<{ note: string; by: string; at: string }>) || [];
        updateData = {
          interviewer_notes: [
            ...existingNotes,
            {
              note,
              by: adminProfile.name || user.id,
              at: now,
            },
          ],
        };
        break;
      }
    }

    // Update application
    const { error: updateError } = await supabase.from("applications").update(updateData).eq("id", id);

    if (updateError) {
      throw updateError;
    }

    // Records the decision even when a later step fails. The early returns below
    // would otherwise skip the audit insert entirely, so a half-applied decision
    // would leave no trace — which is exactly when the trail matters most.
    const auditPartialFailure = async (stage: string, message: string) => {
      const { error: auditError } = await supabase.from("application_audit_logs").insert({
        application_id: id,
        actor_user_id: user.id,
        action,
        details: { note, rejectionReason, partialFailure: { stage, message } },
      });
      if (auditError) {
        logError(auditError, { action: "admin/applications.auditPartialFailure", extra: { applicationId: id, stage } });
      }
    };

    // Update profile if needed
    if (Object.keys(profileUpdate).length > 0) {
      // These writes touch `status` and `role`, which migration 00296 revoked from
      // the `authenticated` role and guards with a trigger. `supabase` here comes
      // from getAuthenticatedUser(), i.e. the caller's own JWT — so this ran as
      // `authenticated` and started failing with 42501 the moment 00296 landed.
      //
      // A service client is the right instrument, not a widening: the caller was
      // already verified as an admin above (hasProfileRole -> 403), and every
      // other admin path that writes these columns uses the service client for
      // exactly this reason.
      const adminDb = createServiceClient();

      const { error: profileError } = await adminDb
        .from("profiles")
        .update(profileUpdate)
        .eq("id", application.user_id);

      if (profileError) {
        // Do NOT swallow this. The application row has already been updated, so a
        // failed profile write leaves an approved application whose applicant was
        // never made a member — and the endpoint previously returned 200 on that,
        // which is how the 00296 breakage stayed invisible.
        logError(profileError, {
          action: "admin/applications.profileUpdate",
          extra: { applicationId: id, userId: application.user_id },
        });
        await auditPartialFailure("profileUpdate", profileError.message);
        return apiError(`Application was updated but the member's profile was not: ${profileError.message}`, 500);
      }

      // On approval, create a member_camp_years row for the current year
      if (action === "approve") {
        const currentYear = new Date().getFullYear();
        const { error: campYearError } = await upsertCampYear(adminDb, application.user_id, currentYear);
        if (campYearError) {
          logError(campYearError, {
            action: "admin/applications.createCampYear",
            extra: { applicationId: id, userId: application.user_id, year: currentYear },
          });
          await auditPartialFailure("createCampYear", campYearError.message);
          return apiError(`Application approved but the camp year was not created: ${campYearError.message}`, 500);
        }
      }

      // Postcondition: application and profile statuses are in sync
      const appStatus = updateData.status as string;
      const profileStatus = (profileUpdate as { status?: string }).status;
      if (!profileError && appStatus && profileStatus) {
        assertApplicationProfileSync(appStatus, profileStatus);
      }
    }

    // Log audit entry
    await supabase.from("application_audit_logs").insert({
      application_id: id,
      actor_user_id: user.id,
      action,
      details: { note, rejectionReason },
    });

    return apiSuccess({ success: true, action });
  } catch (error) {
    logError(error, { action: "admin/applications/[id]" });
    return apiError("Failed to perform action", 500);
  }
}
