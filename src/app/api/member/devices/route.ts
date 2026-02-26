import type { NextRequest } from "next/server";

import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";

const registerTokenSchema = z.object({
  token: z.string().min(1).max(500),
  platform: z.enum(["ios", "android"]),
  environment: z.enum(["sandbox", "production"]).default("production"),
});

const deleteTokenSchema = z.object({
  token: z.string().min(1).max(500),
});

/**
 * GET /api/member/devices
 * Returns the authenticated member's registered device tokens.
 */
export async function GET(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const { data: tokens, error: queryError } = await supabase
      .from("device_tokens")
      .select("id, token, platform, environment, is_active, created_at, updated_at")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .order("created_at", { ascending: false });

    if (queryError) throw queryError;

    const transformed = (tokens || []).map((t) => ({
      id: t.id,
      token: t.token,
      platform: t.platform,
      environment: t.environment,
      isActive: t.is_active,
      createdAt: t.created_at,
      updatedAt: t.updated_at,
    }));

    return apiSuccess({ devices: transformed });
  } catch (err) {
    logError(err, { action: "member/devices" });
    return apiError("Failed to fetch devices", 500);
  }
}

/**
 * POST /api/member/devices
 * Register a device token for push notifications.
 * Upserts on (user_id, token) to handle app restarts gracefully.
 */
export async function POST(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const body = await request.json();
    const validated = registerTokenSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.errors[0].message, 400);

    const { token, platform, environment } = validated.data;

    const { data: device, error: upsertError } = await supabase
      .from("device_tokens")
      .upsert(
        {
          user_id: user.id,
          token,
          platform,
          environment,
          is_active: true,
        },
        { onConflict: "user_id,token" },
      )
      .select("id")
      .single();

    if (upsertError) throw upsertError;

    return apiSuccess({ id: device?.id, registered: true }, 201);
  } catch (err) {
    logError(err, { action: "member/devices" });
    const message = err instanceof Error ? err.message : "Failed to register device";
    return apiError(message, 500);
  }
}

/**
 * DELETE /api/member/devices
 * Unregister a device token (deactivates rather than hard-deletes).
 * Body: { token: string }
 */
export async function DELETE(request: NextRequest) {
  const { user, supabase, error } = await getAuthenticatedUser(request);
  if (error || !user || !supabase) return apiError(error || "Unauthorized", 401);

  try {
    const body = await request.json();
    const validated = deleteTokenSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.errors[0].message, 400);

    const { error: updateError } = await supabase
      .from("device_tokens")
      .update({ is_active: false })
      .eq("user_id", user.id)
      .eq("token", validated.data.token);

    if (updateError) throw updateError;

    return apiSuccess({ unregistered: true });
  } catch (err) {
    logError(err, { action: "member/devices" });
    const message = err instanceof Error ? err.message : "Failed to unregister device";
    return apiError(message, 500);
  }
}
