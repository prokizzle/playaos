import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { getPlayaos } from "@/lib/playaos";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { globalBackend } from "@/lib/playaos/flag";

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
  const playaosAuth =
    globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const devices = await (
      playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")
    ).devices.list(user.id);

    return apiSuccess({ devices });
  } catch (err) {
    logError(err, { action: "member/devices" });
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
    return apiError("Failed to fetch devices", 500);
  }
}

/**
 * POST /api/member/devices
 * Register a device token for push notifications.
 * Upserts on (user_id, token) to handle app restarts gracefully.
 */
export async function POST(request: NextRequest) {
  const playaosAuth =
    globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const body = await request.json();
    const validated = registerTokenSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const result = await (
      playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")
    ).devices.register(user.id, validated.data);

    return apiSuccess(result, 201);
  } catch (err) {
    logError(err, { action: "member/devices" });
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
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
  const playaosAuth =
    globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const body = await request.json();
    const validated = deleteTokenSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const result = await (
      playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")
    ).devices.unregister(user.id, validated.data.token);

    return apiSuccess(result);
  } catch (err) {
    logError(err, { action: "member/devices" });
    if (err instanceof ApiClientError) return apiError(err.message, err.status, err);
    const message = err instanceof Error ? err.message : "Failed to unregister device";
    return apiError(message, 500);
  }
}
