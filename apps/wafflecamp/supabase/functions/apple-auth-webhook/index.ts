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
import { type AppleWebhookClient, AppleWebhookUnavailableError, createAppleWebhook } from "./handler.ts";

/** Apple's JWKS endpoint for verifying JWTs */
const APPLE_JWKS_URL = "https://appleid.apple.com/auth/keys";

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
  try {
    const response = await fetch(APPLE_JWKS_URL, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error("Apple JWKS unavailable");
    const jwks = await response.json();
    if (!Array.isArray(jwks.keys)) throw new Error("Invalid Apple JWKS");
    return jwks.keys;
  } catch {
    throw new AppleWebhookUnavailableError("Apple JWKS unavailable");
  }
}

/** Base64URL decode */
function base64UrlDecode(input: string): Uint8Array<ArrayBuffer> {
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
async function findUserByAppleSub(supabase: ReturnType<typeof createClient>, appleSub: string) {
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

serve(
  createAppleWebhook({
    supabaseUrl: Deno.env.get("SUPABASE_URL"),
    supabaseServiceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    appleClientId: Deno.env.get("APPLE_CLIENT_ID"),
    createClient: (url, key) =>
      createClient(url, key, {
        auth: { autoRefreshToken: false, persistSession: false },
      }) as unknown as AppleWebhookClient,
    verifyAppleJwt,
    findUserByAppleSub: (client, sub) => findUserByAppleSub(client as unknown as ReturnType<typeof createClient>, sub),
  }),
);
