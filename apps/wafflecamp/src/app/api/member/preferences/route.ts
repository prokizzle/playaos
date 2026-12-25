import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getPlayaos } from "@/lib/playaos";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { PreferencesError } from "@/lib/playaos/domains/preferences";
import { globalBackend } from "@/lib/playaos/flag";

/** Partial updates merge onto stored prefs plus defaults — safe for older clients omitting newer keys. */
const adminNotificationsPatchSchema = z
  .object({
    applications: z.boolean().optional(),
    payments: z.boolean().optional(),
    shifts: z.boolean().optional(),
    logistics: z.boolean().optional(),
    shiftCoverageAlerts: z.boolean().optional(),
  })
  .strict()
  .refine((obj) => Object.keys(obj).length > 0, { message: "adminNotifications cannot be empty" });

const communicationPrefsSchema = z.object({
  emailMarketingOptIn: z.boolean(),
  adminNotifications: adminNotificationsPatchSchema.optional(),
});

function preferencesError(error: unknown) {
  logError(error, { action: "member/preferences" });
  if (error instanceof PreferencesError || error instanceof ApiClientError) {
    return apiError(error.message, error.status, error instanceof ApiClientError ? error : undefined);
  }
  return apiError("Internal server error", 500);
}

/** GET /api/member/preferences — acting member's communication and notification preferences. */
export async function GET(request: NextRequest) {
  const playaosAuth =
    globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);
  try {
    const result = await (
      playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")
    ).preferences.get(user.id);
    return apiSuccess(result);
  } catch (error) {
    return preferencesError(error);
  }
}

/** PATCH /api/member/preferences — partial admin toggles merge with stored preferences. */
export async function PATCH(request: NextRequest) {
  const playaosAuth =
    globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);
  try {
    const validated = communicationPrefsSchema.safeParse(await request.json());
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);
    await (playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")).preferences.update(
      user.id,
      validated.data,
    );
    return apiSuccess({ success: true });
  } catch (error) {
    return preferencesError(error);
  }
}
