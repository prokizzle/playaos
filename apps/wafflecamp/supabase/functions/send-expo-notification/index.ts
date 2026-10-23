// Edge Function: send-expo-notification
// Sends push notifications via the Expo Push API using expo_push_token from profiles.
// No APNs/FCM credentials needed — Expo handles platform delivery.
//
// Payload:
//   user_ids?: string[]     — target specific users by profile ID
//   role?: string           — target all users with this role
//   title: string
//   body: string
//   category: string        — notification category for deep-link routing on mobile
//   data?: Record<string, string>
//   badge?: number

import { legacyWriteFreezeResponse } from "../_shared/legacy-write-freeze.ts";

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_CHUNK_SIZE = 100; // Expo recommends max 100 messages per request

interface PushPayload {
  user_ids?: string[];
  role?: string;
  title: string;
  body: string;
  category: string;
  data?: Record<string, string>;
  badge?: number;
}

interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  sound?: "default";
  badge?: number;
  categoryId?: string;
  data?: Record<string, string>;
}

interface ExpoTicket {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string };
}

function chunk<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

async function sendChunk(messages: ExpoMessage[]): Promise<ExpoTicket[]> {
  const res = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(messages),
  });

  if (!res.ok) {
    throw new Error(`Expo API error: ${res.status} ${await res.text()}`);
  }

  const json = await res.json();
  return json.data as ExpoTicket[];
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const frozen = legacyWriteFreezeResponse(Deno.env.get("LEGACY_WRITE_FREEZE"), corsHeaders);
  if (frozen) return frozen;

  // Verify caller is authenticated with the service role key.
  // Accept SUPABASE_SERVICE_ROLE_KEY (JWT) or SUPABASE_SECRET_KEY (integration fallback).
  const authHeader = req.headers.get("Authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY");
  if (!token || !serviceKey || token !== serviceKey) {
    return new Response(JSON.stringify({ success: false, error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const payload: PushPayload = await req.json();

    if (!payload.title || !payload.body || !payload.category) {
      return new Response(
        JSON.stringify({ success: false, error: "Missing required fields: title, body, category" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const hasUserIds = Array.isArray(payload.user_ids) && payload.user_ids.length > 0;
    if (!hasUserIds && !payload.role) {
      return new Response(
        JSON.stringify({ success: false, error: "Must specify either user_ids or role (use role: 'all' for everyone)" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Resolve target users → expo_push_token
    // role="all" means no role filter (send to everyone with a token)
    let query = supabase.from("profiles").select("id, expo_push_token").not("expo_push_token", "is", null);

    if (hasUserIds) {
      query = query.in("id", payload.user_ids!);
    } else if (payload.role && payload.role !== "all") {
      // Include super_admin when targeting admin role so no admin is missed
      const roles = payload.role === "admin" ? ["admin", "super_admin"] : [payload.role];
      query = query.in("role", roles);
    }

    const { data: profiles, error: profilesError } = await query;

    if (profilesError) {
      throw new Error(`Failed to fetch profiles: ${profilesError.message}`);
    }

    const targets = (profiles ?? []).filter((p) => p.expo_push_token);

    if (targets.length === 0) {
      return new Response(
        JSON.stringify({ success: true, sent: 0, message: "No users with Expo push tokens found" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const messages: ExpoMessage[] = targets.map((p) => ({
      to: p.expo_push_token,
      title: payload.title,
      body: payload.body,
      sound: "default",
      categoryId: payload.category,
      ...(payload.badge !== undefined ? { badge: payload.badge } : {}),
      ...(payload.data ? { data: { ...payload.data, category: payload.category } } : { data: { category: payload.category } }),
    }));

    // Send in chunks of 100
    const chunks = chunk(messages, EXPO_CHUNK_SIZE);
    const allTickets: ExpoTicket[] = [];

    for (const batch of chunks) {
      const tickets = await sendChunk(batch);
      allTickets.push(...tickets);
    }

    // Collect profile IDs whose Expo tokens returned DeviceNotRegistered — clear them from profiles
    const invalidProfileIds: string[] = [];
    for (let i = 0; i < allTickets.length; i++) {
      const ticket = allTickets[i];
      if (ticket.status === "error" && ticket.details?.error === "DeviceNotRegistered") {
        invalidProfileIds.push(targets[i].id);
      }
    }

    if (invalidProfileIds.length > 0) {
      await supabase.from("profiles").update({ expo_push_token: null }).in("id", invalidProfileIds);
      console.log(`Cleared ${invalidProfileIds.length} invalid Expo push tokens`);
    }

    const successCount = allTickets.filter((t) => t.status === "ok").length;
    const failCount = allTickets.filter((t) => t.status === "error").length;

    return new Response(
      JSON.stringify({ success: true, sent: successCount, failed: failCount, cleared: invalidProfileIds.length }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (error) {
    console.error("send-expo-notification error:", error);
    return new Response(
      JSON.stringify({ success: false, error: error instanceof Error ? error.message : "Failed to send notification" }),
      {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
