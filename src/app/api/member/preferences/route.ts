import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { createServiceClient } from "@/lib/supabase/server";

const communicationPrefsSchema = z.object({
  emailMarketingOptIn: z.boolean(),
});

const adminNotificationPrefsSchema = z.object({
  applications: z.boolean(),
  payments: z.boolean(),
  shifts: z.boolean(),
  logistics: z.boolean(),
});

/**
 * GET /api/member/preferences
 * Returns the authenticated member's communication and notification preferences.
 */
export async function GET(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const serviceClient = createServiceClient();

    const { data: profile } = await serviceClient
      .from("profiles")
      .select("email_marketing_opt_in, admin_notification_prefs, role")
      .eq("id", user.id)
      .single();

    if (!profile) {
      return apiError("Profile not found", 404);
    }

    const response: Record<string, unknown> = {
      emailMarketingOptIn: profile.email_marketing_opt_in ?? false,
    };

    // Include admin notification prefs only for admins
    if (["admin", "super_admin"].includes(profile.role || "")) {
      const adminPrefs = (profile.admin_notification_prefs as Record<string, boolean>) ?? {
        applications: true,
        payments: true,
        shifts: true,
        logistics: true,
      };
      response.adminNotifications = adminPrefs;
    }

    return apiSuccess(response);
  } catch (err) {
    logError(err, { action: "member/preferences" });
    return apiError("Failed to fetch preferences", 500);
  }
}

/**
 * PATCH /api/member/preferences
 * Updates the authenticated member's communication preferences.
 * Body: { emailMarketingOptIn: boolean }
 * Optionally includes admin notification prefs for admin users:
 *   { emailMarketingOptIn: boolean, adminNotifications?: { applications, payments, shifts, logistics } }
 */
export async function PATCH(request: NextRequest) {
  const { user, error } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", 401);
  }

  try {
    const body = await request.json();

    // Validate communication preferences
    const validated = communicationPrefsSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.errors[0].message, 400);
    }

    const serviceClient = createServiceClient();
    const { emailMarketingOptIn } = validated.data;

    const updateData: Record<string, unknown> = {
      email_marketing_opt_in: emailMarketingOptIn,
    };

    // Track opt-in/opt-out timestamps for legal compliance
    if (emailMarketingOptIn) {
      updateData.marketing_opt_in_at = new Date().toISOString();
    } else {
      updateData.marketing_opt_out_at = new Date().toISOString();
    }

    // Handle admin notification prefs if provided
    if (body.adminNotifications !== undefined) {
      const { data: profile } = await serviceClient.from("profiles").select("role").eq("id", user.id).single();

      if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
        return apiError("Admin notification preferences require admin role", 403);
      }

      const adminValidated = adminNotificationPrefsSchema.safeParse(body.adminNotifications);
      if (!adminValidated.success) {
        return apiError(adminValidated.error.errors[0].message, 400);
      }

      updateData.admin_notification_prefs = adminValidated.data;
    }

    const { error: updateError } = await serviceClient.from("profiles").update(updateData).eq("id", user.id);

    if (updateError) {
      throw updateError;
    }

    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "member/preferences" });
    const message = err instanceof Error ? err.message : "Failed to update preferences";
    return apiError(message, 500);
  }
}
