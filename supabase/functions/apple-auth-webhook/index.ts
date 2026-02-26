// Edge Function: apple-auth-webhook
// Receives Apple Sign In server-to-server notifications
// Apple sends these when a user revokes credentials, deletes, disables, or re-enables their account.
//
// Register this endpoint URL in Apple Developer Portal:
//   Certificates, Identifiers & Profiles → Configure Sign in with Apple → Server-to-Server Notification Endpoint
//
// No Vault secrets required — Apple's public keys are fetched from their JWKS endpoint.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/** Apple's JWKS endpoint for verifying JWTs */
const APPLE_JWKS_URL = "https://appleid.apple.com/auth/keys";

/** Apple event types */
type AppleEventType = "consent-revoked" | "account-delete" | "email-disabled" | "email-enabled";

interface AppleEvent {
  type: AppleEventType;
  sub: string; // Apple user identifier
  email?: string;
  is_private_email?: string;
  event_time: number;
}

interface AppleJwtPayload {
  iss: string;
  aud: string;
  iat: number;
  jti: string;
  events: string; // JSON-encoded AppleEvent
}

interface JwksKey {
  kty: string;
  kid: string;
  use: string;
  alg: string;
  n: string;
  e: string;
}

/** Fetch Apple's public keys */
async function fetchApplePublicKeys(): Promise<JwksKey[]> {
  const response = await fetch(APPLE_JWKS_URL);
  if (!response.ok) {
    throw new Error(`Failed to fetch Apple JWKS: ${response.status}`);
  }
  const jwks = await response.json();
  return jwks.keys;
}

/** Base64URL decode */
function base64UrlDecode(input: string): Uint8Array {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/** Import an RSA public key from JWKS components */
async function importRsaKey(key: JwksKey): Promise<CryptoKey> {
  const jwk = {
    kty: key.kty,
    n: key.n,
    e: key.e,
    alg: key.alg,
    ext: true,
  };
  return crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
}

/** Verify Apple's JWT and return the decoded payload */
async function verifyAppleJwt(token: string, expectedAud: string): Promise<AppleJwtPayload> {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid JWT format");
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64)));

  // Fetch Apple's public keys and find the matching one
  const keys = await fetchApplePublicKeys();
  const matchingKey = keys.find((k) => k.kid === header.kid);
  if (!matchingKey) {
    throw new Error(`No matching Apple public key for kid: ${header.kid}`);
  }

  // Verify the signature
  const cryptoKey = await importRsaKey(matchingKey);
  const data = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const signature = base64UrlDecode(signatureB64);

  const isValid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, signature, data);
  if (!isValid) {
    throw new Error("Invalid JWT signature");
  }

  const payload: AppleJwtPayload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64)));

  // Verify issuer
  if (payload.iss !== "https://appleid.apple.com") {
    throw new Error(`Invalid issuer: ${payload.iss}`);
  }

  // Verify audience matches our Apple client ID
  if (payload.aud !== expectedAud) {
    throw new Error("Invalid audience");
  }

  return payload;
}

/**
 * Find a Supabase user by their Apple `sub` claim.
 * Pages through all users since listUsers returns paginated results.
 */
async function findUserByAppleSub(
  supabase: ReturnType<typeof createClient>,
  appleSub: string,
) {
  const PAGE_SIZE = 100;
  let page = 1;

  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: PAGE_SIZE,
    });
    if (error) throw error;

    const match = data.users.find((u) =>
      u.identities?.some((i) => i.provider === "apple" && i.identity_data?.sub === appleSub),
    );
    if (match) return match;

    // No more pages
    if (data.users.length < PAGE_SIZE) return null;
    page++;
  }
}

serve(async (req) => {
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  try {
    // Apple sends the payload as application/x-www-form-urlencoded with a "payload" field
    const formData = await req.formData();
    const payloadJwt = formData.get("payload");

    if (!payloadJwt || typeof payloadJwt !== "string") {
      throw new Error("Missing payload in request body");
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

    // Verify and decode the JWT (validates iss + aud)
    const jwtPayload = await verifyAppleJwt(payloadJwt, appleClientId);
    const event: AppleEvent = JSON.parse(jwtPayload.events);

    console.log(`Apple auth event: ${event.type} for sub: ${event.sub}`);

    // Create Supabase admin client
    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Find the Supabase user by their Apple provider identity (pages through all users)
    const user = await findUserByAppleSub(supabase, event.sub);

    if (!user) {
      console.warn(`No Supabase user found for Apple sub: ${event.sub}`);
      // Return 200 so Apple doesn't retry — the user may have already been deleted
      return new Response(JSON.stringify({ received: true, action: "no_user_found" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    console.log(`Found Supabase user ${user.id} for Apple sub ${event.sub}`);

    switch (event.type) {
      case "consent-revoked":
      case "account-delete": {
        // User revoked Apple Sign In or deleted their Apple account
        // Ban the user (prevents sign-in) and flag their profile
        const { error: banError } = await supabase.auth.admin.updateUserById(user.id, {
          ban_duration: "876600h", // ~100 years (effectively permanent)
        });
        if (banError) throw banError;

        // Flag the profile so admins can see why
        const { error: profileError } = await supabase
          .from("profiles")
          .update({
            status: "deactivated",
            updated_at: new Date().toISOString(),
          })
          .eq("id", user.id);

        if (profileError) {
          console.error(`Failed to deactivate profile for user ${user.id}:`, profileError);
        }

        console.log(`User ${user.id} deactivated due to Apple ${event.type}`);
        break;
      }

      case "email-disabled": {
        // Apple relay email was disabled — user can still sign in
        // Log it but don't take action; email delivery will bounce naturally
        console.log(`Apple relay email disabled for user ${user.id}`);
        break;
      }

      case "email-enabled": {
        // Apple relay email was re-enabled
        console.log(`Apple relay email re-enabled for user ${user.id}`);
        break;
      }

      default:
        console.warn(`Unknown Apple event type: ${event.type}`);
    }

    return new Response(JSON.stringify({ received: true, action: event.type }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Apple auth webhook error:", error);
    // Return generic error message — don't leak internal details
    return new Response(JSON.stringify({ error: "Webhook processing failed" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }
});
