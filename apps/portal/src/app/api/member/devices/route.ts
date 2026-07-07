import type { NextRequest } from "next/server";

import { dbAdmin } from "@playa-os/db/client";
import { deviceTokens } from "@playa-os/db/schema";
import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const orgId = user.orgId;
    const tokens = await dbAdmin.query.deviceTokens.findMany({
      where: and(eq(deviceTokens.userId, user.id), eq(deviceTokens.isActive, true), eq(deviceTokens.orgId, orgId)),
      orderBy: [desc(deviceTokens.createdAt)],
    });

    const transformed = tokens.map((t) => ({
      id: t.id,
      token: t.token,
      platform: t.platform,
      environment: t.environment,
      isActive: t.isActive,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const body = await request.json();
    const validated = registerTokenSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { token, platform, environment } = validated.data;
    const orgId = user.orgId;

    const [device] = await dbAdmin
      .insert(deviceTokens)
      .values({
        userId: user.id,
        token,
        platform,
        environment,
        isActive: true,
        orgId,
      })
      .onConflictDoUpdate({
        target: [deviceTokens.userId, deviceTokens.token],
        set: { isActive: true, updatedAt: new Date().toISOString() },
      })
      .returning({ id: deviceTokens.id });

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
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  try {
    const body = await request.json();
    const validated = deleteTokenSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const orgId = user.orgId;

    await dbAdmin
      .update(deviceTokens)
      .set({ isActive: false, updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(deviceTokens.userId, user.id),
          eq(deviceTokens.token, validated.data.token),
          eq(deviceTokens.orgId, orgId),
        ),
      );

    return apiSuccess({ unregistered: true });
  } catch (err) {
    logError(err, { action: "member/devices" });
    const message = err instanceof Error ? err.message : "Failed to unregister device";
    return apiError(message, 500);
  }
}
