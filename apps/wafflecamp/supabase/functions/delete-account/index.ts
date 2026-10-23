// Edge Function: delete-account
// Permanently deletes the authenticated user's account and associated data.
// Mirrors the web app's deleteAccountAction() in a Supabase Edge Function.
//
// Security: User ID is extracted from the verified JWT, never from the request body.

import { legacyWriteFreezeResponse } from "../_shared/legacy-write-freeze.ts";

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const frozen = legacyWriteFreezeResponse(Deno.env.get("LEGACY_WRITE_FREEZE"), corsHeaders);
  if (frozen) return frozen;

  if (req.method !== "DELETE") {
    return new Response(
      JSON.stringify({ success: false, error: "Method not allowed" }),
      {
        status: 405,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // 1. Verify caller's JWT using a user-scoped client
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ success: false, error: "Missing authorization" }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !user) {
      return new Response(
        JSON.stringify({ success: false, error: "Invalid or expired session" }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const userId = user.id;

    // 2. Use service-role client for destructive operations
    const serviceClient = createClient(supabaseUrl, supabaseServiceKey);

    // Fetch email before deleting for Resend contact cleanup
    const { data: profile } = await serviceClient
      .from("profiles")
      .select("email")
      .eq("id", userId)
      .single();

    // 3. Clean up NO ACTION FK references — log failures but still proceed
    // IMPORTANT: Keep this list in sync with src/lib/queries/profile-cleanup.ts
    const fkDelete: [string, string][] = [
      ["dismissed_duplicates", "dismissed_by"],
      ["account_merge_logs", "primary_profile_id"],
      ["account_merge_logs", "merged_by"],
      ["email_broadcast_recipients", "user_id"],
      ["email_filter_presets", "created_by"],
      // admin_google_tokens has ON DELETE RESTRICT → profiles; must be deleted before
      // auth.users deletion cascades to profiles to avoid FK violation.
      ["admin_google_tokens", "user_id"],
    ];
    const fkNullify: [string, string][] = [
      ["applications", "assigned_interviewer_id"],
      ["dues_payments", "paid_by_user_id"],
      ["meetings", "created_by"],
      ["bike_inventory", "current_renter_id"],
      ["bike_inventory", "owner_id"],
      ["bike_rentals", "checked_out_by"],
      ["bike_rentals", "returned_to"],
      ["menu_items", "created_by"],
      ["inventory_audit_logs", "audited_by"],
    ];
    await Promise.all([
      ...fkDelete.map(async ([table, column]) => {
        const { error: cleanupError } = await serviceClient
          .from(table)
          .delete()
          .eq(column, userId);
        if (cleanupError) console.error(`Cleanup failed for ${table}.${column}:`, cleanupError);
      }),
      ...fkNullify.map(async ([table, column]) => {
        const { error: cleanupError } = await serviceClient
          .from(table)
          .update({ [column]: null })
          .eq(column, userId);
        if (cleanupError) console.error(`Cleanup failed for ${table}.${column}:`, cleanupError);
      }),
    ]);

    // 4. Delete the auth user (cascades to profiles via FK)
    const { error: deleteError } =
      await serviceClient.auth.admin.deleteUser(userId);
    if (deleteError) {
      console.error("Failed to delete user:", deleteError);
      return new Response(
        JSON.stringify({
          success: false,
          error: "Failed to delete account. Please try again.",
        }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 5. Fire-and-forget Resend contact removal
    const resendApiKey = Deno.env.get("RESEND_API_KEY");
    if (profile?.email && resendApiKey) {
      fetch("https://api.resend.com/audiences/default/contacts", {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email: profile.email }),
      }).catch((e) => console.error("Resend cleanup failed:", e));
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Delete account error:", error);
    return new Response(
      JSON.stringify({ success: false, error: error instanceof Error ? error.message : "Failed to delete account" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
