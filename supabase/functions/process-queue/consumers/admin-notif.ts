import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { eventScopedData } from "./event-scope.ts";

/**
 * Process an admin notification queue message.
 * Looks up opted-in admins and records an in-app notification (PLA-532: OneSignal removed).
 */
export async function processAdminNotifMessage(message: Record<string, unknown>): Promise<void> {
  const { memberName, changeType, orgId } = message as {
    memberName: string;
    memberId: string;
    changeType: string;
    changeDetails: string[];
    orgId: string;
  };

  // Validate before any early return, so a malformed eventId fails (and retries to the DLQ)
  // even when no admin is opted in. Legacy messages without eventId get org-wide `data: {}`.
  const data = eventScopedData(message);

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

  const adminIds = optedIn.map((a: Record<string, unknown>) => a.id as string);

  // PLA-532: OneSignal removed. Record the notification to notification_log — realtime
  // listeners on that table deliver the in-app toast to online admins.
  const { error: logErr } = await supabase.from("notification_log").insert({
    user_ids: adminIds,
    category: "member_logistics_notification",
    title: "Member Update",
    body: `${memberName} updated their ${changeType.toLowerCase()}`,
    data,
    status: "sent",
    sent_at: new Date().toISOString(),
    org_id: orgId,
  });

  if (logErr) throw new Error(`Failed to record admin notification: ${logErr.message}`);
}
