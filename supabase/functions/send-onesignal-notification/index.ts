// Edge Function: send-onesignal-notification
// Sends push notifications via OneSignal REST API
//
// Required Vault secrets:
//   - ONESIGNAL_APP_ID: Your OneSignal App ID
//   - ONESIGNAL_REST_API_KEY: Your OneSignal REST API Key

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

interface NotificationPayload {
  // Target users by ID, subscription ID, role, external IDs, or segments
  user_ids?: string[];
  subscription_ids?: string[];
  external_user_ids?: string[];
  role?: string;
  segments?: string[];

  // Notification content
  title: string;
  body: string;
  category?: string;
  data?: Record<string, string>;
  badge?: number;
}

interface OneSignalNotification {
  app_id: string;
  include_subscription_ids?: string[];
  include_aliases?: { external_id: string[] };
  included_segments?: string[];
  contents: { en: string };
  headings: { en: string };
  data?: Record<string, string>;
  ios_category?: string;
  ios_badgeType?: string;
  ios_badgeCount?: number;
}

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Get OneSignal credentials from environment
    const oneSignalAppId = Deno.env.get("ONESIGNAL_APP_ID");
    const oneSignalApiKey = Deno.env.get("ONESIGNAL_REST_API_KEY");

    if (!oneSignalAppId || !oneSignalApiKey) {
      throw new Error("Missing OneSignal configuration. Check Vault secrets.");
    }

    // Parse request body
    const payload: NotificationPayload = await req.json();

    if (!payload.title || !payload.body) {
      throw new Error("Missing required fields: title, body");
    }

    if (
      !payload.user_ids &&
      !payload.subscription_ids &&
      !payload.external_user_ids &&
      !payload.role &&
      !payload.segments
    ) {
      throw new Error(
        "Must specify one of: user_ids, subscription_ids, external_user_ids, role, or segments"
      );
    }

    // Create Supabase client with service role
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Resolve subscription IDs if needed
    let subscriptionIds: string[] = [];
    let externalUserIds: string[] = [];

    if (payload.subscription_ids) {
      // Use provided subscription IDs directly
      subscriptionIds = payload.subscription_ids;
    } else if (payload.external_user_ids) {
      // Use external user IDs (OneSignal will resolve them)
      externalUserIds = payload.external_user_ids;
    } else if (payload.user_ids) {
      // Target by external_id (user id). Mobile app calls OneSignal.login(userId), so
      // OneSignal delivers to all devices for that user without needing subscription IDs in DB.
      externalUserIds = payload.user_ids;
    } else if (payload.role) {
      // Get all user IDs with this role; target via OneSignal external_id (mobile uses login(userId)).
      const { data: profiles, error } = await supabase
        .from("profiles")
        .select("id")
        .eq("role", payload.role);

      if (error) {
        throw new Error(`Failed to fetch profiles: ${error.message}`);
      }

      if (!profiles || profiles.length === 0) {
        return new Response(
          JSON.stringify({
            success: true,
            sent: 0,
            message: "No users with specified role",
          }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      externalUserIds = profiles.map((p) => p.id);
    }

    // Build OneSignal notification payload
    const notification: OneSignalNotification = {
      app_id: oneSignalAppId,
      contents: { en: payload.body },
      headings: { en: payload.title },
    };

    // Segment targeting (mutually exclusive with device-level targeting in OneSignal)
    if (payload.segments && payload.segments.length > 0) {
      notification.included_segments = payload.segments;
    } else if (subscriptionIds.length > 0) {
      notification.include_subscription_ids = subscriptionIds;
    } else if (externalUserIds.length > 0) {
      notification.include_aliases = { external_id: externalUserIds };
    }

    if (payload.category) {
      notification.ios_category = payload.category;
    }

    if (payload.data) {
      notification.data = payload.data;
    }

    if (payload.badge !== undefined) {
      notification.ios_badgeType = "SetTo";
      notification.ios_badgeCount = payload.badge;
    }

    // Send notification via OneSignal API
    const response = await fetch("https://onesignal.com/api/v1/notifications", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${oneSignalApiKey}`,
      },
      body: JSON.stringify(notification),
    });

    const result = await response.json();

    if (!response.ok) {
      console.error("OneSignal API error:", result);
      throw new Error(result.errors?.[0] || "OneSignal API error");
    }

    return new Response(
      JSON.stringify({
        success: true,
        notification_id: result.id,
        recipients: result.recipients || 0,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Push notification error:", error);
    return new Response(JSON.stringify({ success: false, error: error.message }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
