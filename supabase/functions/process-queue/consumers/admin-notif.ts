import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * Process an admin notification queue message.
 * Looks up opted-in admins and sends push via OneSignal.
 */
export async function processAdminNotifMessage(message: Record<string, unknown>): Promise<void> {
  const { memberName, changeType, orgId } = message as {
    memberName: string;
    memberId: string;
    changeType: string;
    changeDetails: string[];
    orgId: string;
  };

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing required env vars: SUPABASE_URL and/or SUPABASE_SERVICE_ROLE_KEY");
  }
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  // Find admins opted into logistics notifications
  const { data: admins, error } = await supabase
    .from("profiles")
    .select("id, admin_notification_prefs")
    .eq("org_id", orgId)
    .in("role", ["admin", "super_admin"]);

  if (error) throw new Error(`DB query failed: ${error.message}`);

  const optedIn = (admins ?? []).filter((a: Record<string, unknown>) => {
    const prefs = a.admin_notification_prefs as Record<string, boolean> | null;
    return prefs?.logistics === true;
  });

  if (optedIn.length === 0) return;

  const appId = Deno.env.get("ONESIGNAL_APP_ID");
  const apiKey = Deno.env.get("ONESIGNAL_REST_API_KEY");
  if (!appId || !apiKey) {
    throw new Error("Missing OneSignal configuration: ONESIGNAL_APP_ID and/or ONESIGNAL_REST_API_KEY are not set");
  }

  const adminIds = optedIn.map((a: Record<string, unknown>) => a.id as string);

  const response = await fetch("https://onesignal.com/api/v1/notifications", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${apiKey}`,
    },
    body: JSON.stringify({
      app_id: appId,
      include_aliases: { external_id: adminIds },
      contents: { en: `${memberName} updated their ${changeType.toLowerCase()}` },
      headings: { en: "Member Update" },
      ios_category: "member_logistics_notification",
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`OneSignal API error ${response.status}: ${errorBody}`);
  }
}
