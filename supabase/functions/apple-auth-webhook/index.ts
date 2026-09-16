/**
 * Edge Function: apple-auth-webhook (PLA-1184)
 *
 * Receives Apple Sign In server-to-server notifications when a user revokes
 * credentials, deletes their Apple account, or toggles private relay email.
 *
 * Register this URL in Apple Developer Portal:
 *   Certificates, Identifiers & Profiles → Sign in with Apple →
 *   Server-to-Server Notification Endpoint
 *   → https://<project>.supabase.co/functions/v1/apple-auth-webhook
 *
 * Auth: Apple's signed JWT (iss/aud/signature). `verify_jwt = false` because
 * Apple does not send a Supabase JWT. Requires APPLE_CLIENT_ID (Services ID).
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import {
  type AppleWebhookSupabase,
  actionForEvent,
  findUserByAppleSub,
  parseAppleEvent,
  revokeAppleLinkedAccess,
  shouldRevokeAccess,
} from "./apply.ts";
import { verifyAppleJwt } from "./jwt.ts";
import { readApplePayloadJwt } from "./payload.ts";

/** Client/request errors Apple should not retry (bad body, bad signature). */
class AppleWebhookClientError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppleWebhookClientError";
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  try {
    let payloadJwt: string;
    try {
      payloadJwt = await readApplePayloadJwt(req);
    } catch (err) {
      throw new AppleWebhookClientError(err instanceof Error ? err.message : "Invalid request body");
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const appleClientId = Deno.env.get("APPLE_CLIENT_ID");

    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error("Missing required environment variables");
    }
    if (!appleClientId) {
      throw new Error("APPLE_CLIENT_ID not configured");
    }

    let jwtPayload;
    try {
      jwtPayload = await verifyAppleJwt(payloadJwt, { expectedAud: appleClientId });
    } catch (err) {
      throw new AppleWebhookClientError(err instanceof Error ? err.message : "Invalid Apple JWT");
    }

    let event;
    try {
      event = parseAppleEvent(jwtPayload.events);
    } catch (err) {
      throw new AppleWebhookClientError(err instanceof Error ? err.message : "Invalid Apple events claim");
    }

    console.log(`Apple auth event: ${event.type} for sub: ${event.sub}`);

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    }) as unknown as AppleWebhookSupabase;

    const user = await findUserByAppleSub(supabase, event.sub);
    if (!user) {
      console.warn(`No Supabase user found for Apple sub: ${event.sub}`);
      // 200 so Apple does not retry — the user may already be gone.
      return json({ received: true, action: "no_user_found" });
    }

    console.log(`Found Supabase user ${user.id} for Apple sub ${event.sub}`);

    if (shouldRevokeAccess(event)) {
      await revokeAppleLinkedAccess(supabase, user.id);
      console.log(`User ${user.id} banned and profiles set inactive due to Apple ${event.type}`);
    } else {
      console.log(`Apple ${event.type} for user ${user.id} — no access change`);
    }

    return json({ received: true, action: actionForEvent(event) });
  } catch (error) {
    console.error("Apple auth webhook error:", error);
    if (error instanceof AppleWebhookClientError) {
      return json({ error: "Webhook processing failed" }, 400);
    }
    // Config / JWKS / DB / Auth Admin failures — 5xx so Apple can retry.
    return json({ error: "Webhook processing failed" }, 500);
  }
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
