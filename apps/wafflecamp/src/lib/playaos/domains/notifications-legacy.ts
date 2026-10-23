import type { PushAudience } from "@/app/(portal)/admin/notifications/constants";
import { invalidate } from "@/lib/cache";
import { ForbiddenError } from "@/lib/errors/errors";
import { requireAuth } from "@/lib/errors/helpers";
import { getExpoPushFunctionUrl } from "@/lib/notifications/functions";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
import { getSupabaseEdgeFunctionKey, getSupabaseProjectUrl } from "@/lib/supabase/env";
import { createClient, createServiceClient } from "@/lib/supabase/server";

interface SendPushInput {
  audience: PushAudience;
  title: string;
  body: string;
}

export async function sendPushNotification(input: SendPushInput) {
  const user = await requireAuth();
  const supabase = createServiceClient();

  // Verify admin role
  const isAdmin = await hasProfileRole(supabase, user.id, ADMIN_LEVEL_ROLES);
  if (!isAdmin) {
    throw new ForbiddenError("Admin access required");
  }

  // Validate input
  if (!input.title || input.title.length > 100) {
    throw new Error("Title is required and must be 100 characters or less");
  }
  if (!input.body || input.body.length > 500) {
    throw new Error("Body is required and must be 500 characters or less");
  }
  if (!input.audience) {
    throw new Error("Audience is required");
  }

  // Map audience to role filter (null = all users)
  const role = input.audience === "all" ? undefined : input.audience;

  const supabaseUrl = getSupabaseProjectUrl();
  const supabaseEdgeKey = getSupabaseEdgeFunctionKey();

  if (!supabaseUrl || !supabaseEdgeKey) {
    throw new Error("Supabase configuration missing");
  }

  const response = await fetch(getExpoPushFunctionUrl(supabaseUrl), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${supabaseEdgeKey}`,
    },
    body: JSON.stringify({
      role: role ?? "all",
      title: input.title,
      body: input.body,
      category: "admin_broadcast",
    }),
  });

  const result = await response.json();

  if (!result.success) {
    await supabase.from("notification_log").insert({
      user_ids: [],
      category: "admin_broadcast",
      title: input.title,
      body: input.body,
      data: { audience: input.audience, sent_by: user.id },
      status: "failed",
      error: result.error || "Unknown error",
    });
    throw new Error(result.error || "Failed to send notification");
  }

  await supabase.from("notification_log").insert({
    user_ids: [],
    category: "admin_broadcast",
    title: input.title,
    body: input.body,
    data: { audience: input.audience, sent_by: user.id },
    status: "sent",
    sent_at: new Date().toISOString(),
  });

  invalidate.adminEmail();

  return { sent: result.sent as number };
}

export type NotificationLogEntry = {
  id: string;
  category: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  status: string;
  error: string | null;
  sent_at: string | null;
  created_at: string;
};

export async function getNotificationHistory(): Promise<NotificationLogEntry[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("notification_log")
    .select("id, category, title, body, data, status, error, sent_at, created_at")
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) return [];
  return (data ?? []) as unknown as NotificationLogEntry[];
}
