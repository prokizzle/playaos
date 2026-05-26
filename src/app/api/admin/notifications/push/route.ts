import type { NextRequest } from "next/server";

import { apiError, apiSuccess, getAuthenticatedUser } from "@playa-os/portal-infra/api/auth";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/lib/drizzle";
import { deviceTokens, profiles } from "@/lib/drizzle/schema/schema";

// ---------------------------------------------------------------------------
// Zod schema
// ---------------------------------------------------------------------------

const pushSchema = z
  .object({
    title: z.string().min(1).max(200),
    body: z.string().min(1).max(500),
    category: z.string().min(1),
    userIds: z.array(z.string().uuid()).optional(),
    role: z.enum(["member", "admin", "super_admin"]).optional(),
    data: z.record(z.string(), z.unknown()).optional(),
    badge: z.number().int().min(0).optional(),
  })
  .refine((d) => d.userIds?.length || d.role, {
    message: "Must specify at least one of: userIds or role",
  });

// ---------------------------------------------------------------------------
// APNs JWT generation (ES256 / Web Crypto)
// ---------------------------------------------------------------------------

interface ApnsPayload {
  aps: {
    alert: { title: string; body: string };
    badge?: number;
    sound?: string;
    category?: string;
    "thread-id"?: string;
    "mutable-content"?: number;
  };
  [key: string]: unknown;
}

function base64url(data: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < data.length; i++) {
    binary += String.fromCharCode(data[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

async function generateApnsJwt(keyId: string, teamId: string, privateKey: string): Promise<string> {
  const encoder = new TextEncoder();

  const header = { alg: "ES256", kid: keyId };
  const claims = { iss: teamId, iat: Math.floor(Date.now() / 1000) };

  const headerB64 = base64url(encoder.encode(JSON.stringify(header)));
  const claimsB64 = base64url(encoder.encode(JSON.stringify(claims)));
  const unsignedToken = `${headerB64}.${claimsB64}`;

  // Import the private key (PKCS#8 PEM)
  const pemContents = privateKey
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s/g, "");

  const binaryKey = Uint8Array.from(atob(pemContents), (c) => c.charCodeAt(0));

  const cryptoKey = await crypto.subtle.importKey("pkcs8", binaryKey, { name: "ECDSA", namedCurve: "P-256" }, false, [
    "sign",
  ]);

  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    cryptoKey,
    encoder.encode(unsignedToken),
  );

  const signatureB64 = base64url(new Uint8Array(signature));
  return `${unsignedToken}.${signatureB64}`;
}

// ---------------------------------------------------------------------------
// Send to a single APNs device
// ---------------------------------------------------------------------------

async function sendToDevice(
  token: string,
  environment: string,
  payload: ApnsPayload,
  jwt: string,
  bundleId: string,
): Promise<{ success: boolean; token: string; error?: string }> {
  const host = environment === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";

  try {
    const response = await fetch(`https://${host}/3/device/${token}`, {
      method: "POST",
      headers: {
        Authorization: `bearer ${jwt}`,
        "apns-topic": bundleId,
        "apns-push-type": "alert",
        "apns-priority": "10",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (response.ok) {
      return { success: true, token };
    }

    const errorBody = await response.text();
    logError(new Error(`APNs error for token ${token}: ${response.status} - ${errorBody}`), {
      action: "apns/sendToDevice",
    });

    // 410 Gone or 400 Bad Request -> token is invalid/unregistered
    if (response.status === 410 || response.status === 400) {
      return { success: false, token, error: `invalid_token: ${response.status}` };
    }

    return { success: false, token, error: `apns_error: ${response.status}` };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    logError(err, { action: "apns/sendToDevice", extra: { token } });
    return { success: false, token, error: `network_error: ${message}` };
  }
}

// ---------------------------------------------------------------------------
// POST /api/admin/notifications/push
// ---------------------------------------------------------------------------

/**
 * Send APNs push notifications directly to iOS devices.
 * Targets by userIds or role; fetches device tokens from DB.
 *
 * Required env vars:
 *   - APNS_KEY_ID
 *   - APNS_TEAM_ID
 *   - APNS_PRIVATE_KEY (contents of the .p8 file)
 *   - APNS_BUNDLE_ID
 */
export async function POST(request: NextRequest) {
  const { user, error, status: authStatus } = await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", authStatus ?? 401);

  if (!["admin", "super_admin"].includes(user.role || "")) {
    return apiError("Admin access required", 403);
  }

  try {
    // Validate env
    const apnsKeyId = process.env.APNS_KEY_ID;
    const apnsTeamId = process.env.APNS_TEAM_ID;
    const apnsPrivateKey = process.env.APNS_PRIVATE_KEY;
    const apnsBundleId = process.env.APNS_BUNDLE_ID;

    if (!apnsKeyId || !apnsTeamId || !apnsPrivateKey || !apnsBundleId) {
      return apiError("Missing APNs configuration (APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY, APNS_BUNDLE_ID)", 500);
    }

    // Parse & validate body
    const reqBody = await request.json();
    const validated = pushSchema.safeParse(reqBody);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { title, body, category, userIds, role, data: extraData, badge } = validated.data;

    // Resolve target user IDs
    let targetUserIds: string[] = userIds ?? [];

    if (role) {
      const roleProfiles = await db.query.profiles.findMany({
        where: eq(profiles.role, role),
        columns: { id: true },
      });

      if (roleProfiles.length === 0 && !targetUserIds.length) {
        return apiSuccess({ sent: 0, failed: 0, deactivated: 0, message: "No users with specified role" });
      }

      targetUserIds = [...targetUserIds, ...roleProfiles.map((p) => p.id)];
    }

    // Fetch active iOS device tokens for targeted users
    const tokens = await db
      .select({
        token: deviceTokens.token,
        environment: deviceTokens.environment,
        userId: deviceTokens.userId,
      })
      .from(deviceTokens)
      .where(
        and(
          eq(deviceTokens.isActive, true),
          eq(deviceTokens.platform, "ios"),
          inArray(deviceTokens.userId, targetUserIds),
        ),
      );

    if (tokens.length === 0) {
      return apiSuccess({ sent: 0, failed: 0, deactivated: 0, message: "No active device tokens found" });
    }

    // Generate APNs JWT
    const jwt = await generateApnsJwt(apnsKeyId, apnsTeamId, apnsPrivateKey);

    // Build APNs payload
    const apnsPayload: ApnsPayload = {
      aps: {
        alert: { title, body },
        sound: "default",
        category,
      },
      ...extraData,
    };

    if (badge !== undefined) {
      apnsPayload.aps.badge = badge;
    }

    // Send to all devices in parallel
    const results = await Promise.all(
      tokens.map((t) => sendToDevice(t.token, t.environment, apnsPayload, jwt, apnsBundleId)),
    );

    // Deactivate invalid tokens
    const invalidTokens = results.filter((r) => !r.success && r.error?.startsWith("invalid_token")).map((r) => r.token);

    if (invalidTokens.length > 0) {
      await db.update(deviceTokens).set({ isActive: false }).where(inArray(deviceTokens.token, invalidTokens));
    }

    const successCount = results.filter((r) => r.success).length;
    const failCount = results.filter((r) => !r.success).length;

    return apiSuccess({
      sent: successCount,
      failed: failCount,
      deactivated: invalidTokens.length,
    });
  } catch (err) {
    logError(err, { action: "admin/notifications/push" });
    const message = err instanceof Error ? err.message : "Failed to send push notification";
    return apiError(message, 500);
  }
}
