// Edge Function: send-push-notification
// Sends APNs push notifications to iOS devices
//
// Required Vault secrets:
//   - APNS_KEY_ID: Your APNs key ID from Apple Developer Portal
//   - APNS_TEAM_ID: Your Apple Developer Team ID
//   - APNS_PRIVATE_KEY: Contents of your .p8 file
//   - APNS_BUNDLE_ID: Your app's bundle identifier

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface PushPayload {
  user_ids?: string[];
  role?: string; // Send to all users with this role
  category: string;
  title: string;
  body: string;
  data?: Record<string, string>;
  badge?: number;
}

interface ApnsPayload {
  aps: {
    alert: {
      title: string;
      body: string;
    };
    badge?: number;
    sound?: string;
    category?: string;
    "thread-id"?: string;
    "mutable-content"?: number;
  };
  [key: string]: unknown;
}

// Generate JWT for APNs authentication
async function generateApnsJwt(keyId: string, teamId: string, privateKey: string): Promise<string> {
  const header = {
    alg: "ES256",
    kid: keyId,
  };

  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: teamId,
    iat: now,
  };

  const encoder = new TextEncoder();

  // Base64URL encode
  const base64url = (data: Uint8Array): string => {
    const base64 = btoa(String.fromCharCode(...data));
    return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
  };

  const headerB64 = base64url(encoder.encode(JSON.stringify(header)));
  const claimsB64 = base64url(encoder.encode(JSON.stringify(claims)));
  const unsignedToken = `${headerB64}.${claimsB64}`;

  // Import the private key
  const pemContents = privateKey
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s/g, "");

  const binaryKey = Uint8Array.from(atob(pemContents), (c) => c.charCodeAt(0));

  const cryptoKey = await crypto.subtle.importKey("pkcs8", binaryKey, { name: "ECDSA", namedCurve: "P-256" }, false, [
    "sign",
  ]);

  // Sign the token
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    cryptoKey,
    encoder.encode(unsignedToken),
  );

  const signatureB64 = base64url(new Uint8Array(signature));
  return `${unsignedToken}.${signatureB64}`;
}

// Send notification to a single device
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
    console.error(`APNs error for token ${token}: ${response.status} - ${errorBody}`);

    // Handle specific APNs errors
    if (response.status === 410 || response.status === 400) {
      // Token is invalid or unregistered - should be deactivated
      return {
        success: false,
        token,
        error: `invalid_token: ${response.status}`,
      };
    }

    return {
      success: false,
      token,
      error: `apns_error: ${response.status}`,
    };
  } catch (error) {
    console.error(`Network error for token ${token}:`, error);
    return { success: false, token, error: `network_error: ${error.message}` };
  }
}

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Get APNs credentials from environment (set via Vault)
    const apnsKeyId = Deno.env.get("APNS_KEY_ID");
    const apnsTeamId = Deno.env.get("APNS_TEAM_ID");
    const apnsPrivateKey = Deno.env.get("APNS_PRIVATE_KEY");
    const apnsBundleId = Deno.env.get("APNS_BUNDLE_ID");

    if (!apnsKeyId || !apnsTeamId || !apnsPrivateKey || !apnsBundleId) {
      throw new Error("Missing APNs configuration. Check Vault secrets.");
    }

    // Parse request body
    const payload: PushPayload = await req.json();

    if (!payload.title || !payload.body || !payload.category) {
      throw new Error("Missing required fields: title, body, category");
    }

    if (!payload.user_ids && !payload.role) {
      throw new Error("Must specify either user_ids or role");
    }

    // Create Supabase client with service role
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Get device tokens
    let query = supabase
      .from("device_tokens")
      .select("token, environment, user_id")
      .eq("is_active", true)
      .eq("platform", "ios");

    if (payload.user_ids) {
      query = query.in("user_id", payload.user_ids);
    } else if (payload.role) {
      // Get user IDs with this role from profiles
      const { data: profiles } = await supabase.from("profiles").select("id").eq("role", payload.role);

      if (!profiles || profiles.length === 0) {
        return new Response(JSON.stringify({ success: true, sent: 0, message: "No users with specified role" }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      query = query.in(
        "user_id",
        profiles.map((p) => p.id),
      );
    }

    const { data: tokens, error: tokensError } = await query;

    if (tokensError) {
      throw new Error(`Failed to fetch tokens: ${tokensError.message}`);
    }

    if (!tokens || tokens.length === 0) {
      return new Response(JSON.stringify({ success: true, sent: 0, message: "No active device tokens found" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Generate APNs JWT
    const jwt = await generateApnsJwt(apnsKeyId, apnsTeamId, apnsPrivateKey);

    // Build APNs payload
    const apnsPayload: ApnsPayload = {
      aps: {
        alert: {
          title: payload.title,
          body: payload.body,
        },
        sound: "default",
        category: payload.category,
      },
      ...payload.data,
    };

    if (payload.badge !== undefined) {
      apnsPayload.aps.badge = payload.badge;
    }

    // Send to all devices
    const results = await Promise.all(
      tokens.map((t) => sendToDevice(t.token, t.environment, apnsPayload, jwt, apnsBundleId)),
    );

    // Deactivate invalid tokens
    const invalidTokens = results.filter((r) => !r.success && r.error?.startsWith("invalid_token")).map((r) => r.token);

    if (invalidTokens.length > 0) {
      await supabase.from("device_tokens").update({ is_active: false }).in("token", invalidTokens);

      console.log(`Deactivated ${invalidTokens.length} invalid tokens`);
    }

    const successCount = results.filter((r) => r.success).length;
    const failCount = results.filter((r) => !r.success).length;

    return new Response(
      JSON.stringify({
        success: true,
        sent: successCount,
        failed: failCount,
        deactivated: invalidTokens.length,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    console.error("Push notification error:", error);
    return new Response(JSON.stringify({ success: false, error: error.message }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
