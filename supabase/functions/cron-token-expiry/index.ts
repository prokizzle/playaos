import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const EXPIRY_WINDOW_DAYS = 7;
const PROACTIVE_REFRESH_HOURS = 48;

interface ExpiringToken {
  user_id: string;
  token_expires_at: string;
  first_name: string | null;
  email: string;
}

interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
}

/**
 * Refresh a Google OAuth access token using the refresh token.
 */
async function refreshAccessToken(refreshToken: string): Promise<GoogleTokenResponse> {
  const clientId = Deno.env.get("GOOGLE_CLIENT_ID");
  const clientSecret = Deno.env.get("GOOGLE_CLIENT_SECRET");

  if (!clientId || !clientSecret) {
    throw new Error("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set");
  }

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!response.ok) {
    let errorDetail: string;
    try {
      const error = await response.json();
      errorDetail = error.error ?? String(response.status);
    } catch {
      errorDetail = `HTTP ${response.status}`;
    }
    throw new Error(`Google token refresh failed: ${errorDetail}`);
  }

  return response.json();
}

Deno.serve(async (req) => {
  try {
    // Verify caller
    const authHeader = req.headers.get("Authorization");
    const expectedKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!authHeader || !expectedKey || authHeader !== `Bearer ${expectedKey}`) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ error: "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY" }),
        { status: 500 },
      );
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey);
    const now = new Date();
    const windowEnd = new Date(now.getTime() + EXPIRY_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();

    // Find tokens expiring within the window (filter out null emails to match original).
    // refresh_token is Vault-backed (ADR-053) and resolved per-row via the RPC below,
    // so it is no longer selected here. token_expires_at stays a plaintext column.
    const { data: rows, error: queryError } = await supabase
      .from("admin_google_tokens")
      .select("user_id, token_expires_at, profiles!inner(first_name, email)")
      .lte("token_expires_at", windowEnd)
      .not("profiles.email", "is", null);

    if (queryError) {
      console.error("Query failed:", queryError);
      return new Response(JSON.stringify({ error: queryError.message }), { status: 500 });
    }

    if (!rows || rows.length === 0) {
      return new Response(JSON.stringify({ success: true, expiring: 0, refreshed: 0, failed: 0 }));
    }

    // Fail fast if Google OAuth credentials are missing
    if (!Deno.env.get("GOOGLE_CLIENT_ID") || !Deno.env.get("GOOGLE_CLIENT_SECRET")) {
      return new Response(
        JSON.stringify({ error: "GOOGLE_CLIENT_ID and/or GOOGLE_CLIENT_SECRET not set" }),
        { status: 500 },
      );
    }

    const proactiveThreshold = new Date(now.getTime() + PROACTIVE_REFRESH_HOURS * 60 * 60 * 1000);
    let refreshed = 0;
    let failed = 0;

    // Process concurrently (matches original Promise.allSettled behavior)
    const results = await Promise.allSettled(
      rows.map(async (row) => {
        const expiresAt = new Date(row.token_expires_at);
        const withinWindow = expiresAt <= proactiveThreshold;

        if (!withinWindow) return;

        // Resolve the refresh token via the locked-down SECURITY DEFINER RPC
        // (Vault-backed, ADR-053) — the vault schema is not exposed to PostgREST.
        const { data: refreshToken, error: secretError } = await supabase.rpc("get_admin_google_refresh_token", {
          p_user_id: row.user_id,
        });
        if (secretError) {
          console.error(`Failed to resolve refresh token for ${row.user_id}:`, secretError);
          failed++;
          return;
        }
        if (!refreshToken || !String(refreshToken).trim()) return;

        try {
          const tokens = await refreshAccessToken(String(refreshToken));

          if (!tokens.access_token || typeof tokens.expires_in !== "number") {
            console.error(`Invalid token response shape for ${row.user_id}: has_access_token=${!!tokens.access_token}, expires_in_type=${typeof tokens.expires_in}`);
            failed++;
            return;
          }

          // Match original: floor(expires_in / 60) - 5 minutes buffer, converted to ms
          const bufferMinutes = Math.floor(tokens.expires_in / 60) - 5;
          const newExpiresAt = new Date(now.getTime() + bufferMinutes * 60 * 1000).toISOString();

          // Rotate via the RPC's read-modify-write, which preserves the stored
          // refresh_token when Google omits one ("").
          const { error: updateError } = await supabase.rpc("set_admin_google_tokens", {
            p_user_id: row.user_id,
            p_access_token: tokens.access_token,
            p_refresh_token: tokens.refresh_token ?? "",
            p_token_expires_at: newExpiresAt,
          });

          if (updateError) {
            console.error(`Failed to update token for ${row.user_id}:`, updateError);
            failed++;
          } else {
            refreshed++;
            const profile = row.profiles as unknown as { email: string };
            console.log(`Refreshed token for ${profile?.email ?? row.user_id}`);
          }
        } catch (err) {
          failed++;
          const message = err instanceof Error ? err.message : String(err);
          const isInvalidGrant = message.includes("invalid_grant");
          const profile = row.profiles as unknown as { email: string };
          const logFn = isInvalidGrant ? console.error : console.warn;
          logFn(JSON.stringify({
            event: "token_refresh_failed",
            email: profile?.email ?? row.user_id,
            permanent: isInvalidGrant,
            error: message,
          }));
        }
      }),
    );

    // Log any unexpected rejections
    for (const [i, result] of results.entries()) {
      if (result.status === "rejected") {
        const profile = rows[i]?.profiles as unknown as { email: string };
        console.error(`Unexpected error for ${profile?.email ?? rows[i]?.user_id}:`, result.reason);
      }
    }

    const allFailed = refreshed === 0 && failed > 0;
    return new Response(
      JSON.stringify({ success: !allFailed, expiring: rows.length, refreshed, failed }),
      { status: allFailed ? 500 : 200 },
    );
  } catch (err) {
    console.error(JSON.stringify({
      event: "cron_token_expiry_error",
      error: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    }));
    return new Response(JSON.stringify({ error: "Internal error" }), { status: 500 });
  }
});
