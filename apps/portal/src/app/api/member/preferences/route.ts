import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const profile = await dbAdmin.query.profiles.findFirst({
      columns: { emailMarketingOptIn: true, adminNotificationPrefs: true, role: true },
      where: and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)),
    });

    if (!profile) {
      return apiError("Profile not found", 404);
    }

    const response: Record<string, unknown> = {
      emailMarketingOptIn: profile.emailMarketingOptIn ?? false,
    };

    // Include admin notification prefs only for admins
    if (["admin", "super_admin"].includes(profile.role || "")) {
      const adminPrefs = (profile.adminNotificationPrefs as Record<string, boolean>) ?? {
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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);

  if (error || !user) {
    return apiError(error || "Unauthorized", authStatus ?? 401);
  }

  try {
    const body = await request.json();

    // Validate communication preferences
    const validated = communicationPrefsSchema.safeParse(body);

    if (!validated.success) {
      return apiError(validated.error.issues[0].message, 400);
    }

    const { emailMarketingOptIn } = validated.data;

    const updateData: Record<string, unknown> = {
      emailMarketingOptIn,
    };

    // Track opt-in/opt-out timestamps for legal compliance
    if (emailMarketingOptIn) {
      updateData.marketingOptInAt = new Date().toISOString();
    } else {
      updateData.marketingOptOutAt = new Date().toISOString();
    }

    // Handle admin notification prefs if provided
    if (body.adminNotifications !== undefined) {
      const profile = await dbAdmin.query.profiles.findFirst({
        columns: { role: true },
        where: and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)),
      });

      if (!profile || !["admin", "super_admin"].includes(profile.role || "")) {
        return apiError("Admin notification preferences require admin role", 403);
      }

      const adminValidated = adminNotificationPrefsSchema.safeParse(body.adminNotifications);
      if (!adminValidated.success) {
        return apiError(adminValidated.error.issues[0].message, 400);
      }

      updateData.adminNotificationPrefs = adminValidated.data;
    }

    await dbAdmin
      .update(profiles)
      .set(updateData as Parameters<ReturnType<typeof dbAdmin.update>["set"]>[0])
      .where(and(eq(profiles.id, user.id), eq(profiles.orgId, user.orgId)));

    return apiSuccess({ success: true });
  } catch (err) {
    logError(err, { action: "member/preferences" });
    const message = err instanceof Error ? err.message : "Failed to update preferences";
    return apiError(message, 500);
  }
}
