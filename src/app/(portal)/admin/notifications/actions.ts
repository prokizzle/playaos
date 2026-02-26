"use server";

import { invalidate } from "@/lib/cache";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { getSupabasePublishableKey, getSupabaseUrl } from "@/lib/supabase/env";
import { createClient, createServiceClient } from "@/lib/supabase/server";

interface SendPushInput {
  segments: string[];
  title: string;
  body: string;
}

export async function sendPushNotification(input: SendPushInput) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = createServiceClient();

      // Verify admin role
      const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();

      if (!profile?.role || !["admin", "super_admin"].includes(profile.role)) {
        throw new Error("Admin access required");
      }

      // Validate input
      if (!input.title || input.title.length > 100) {
        throw new Error("Title is required and must be 100 characters or less");
      }
      if (!input.body || input.body.length > 500) {
        throw new Error("Body is required and must be 500 characters or less");
      }
      if (!input.segments || input.segments.length === 0) {
        throw new Error("At least one segment is required");
      }

      // Call edge function
      const supabaseUrl = getSupabaseUrl();
      const supabaseAnonKey = getSupabasePublishableKey();

      if (!supabaseUrl || !supabaseAnonKey) {
        throw new Error("Supabase configuration missing");
      }

      const response = await fetch(`${supabaseUrl}/functions/v1/send-onesignal-notification`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${supabaseAnonKey}`,
        },
        body: JSON.stringify({
          segments: input.segments,
          title: input.title,
          body: input.body,
          category: "admin_broadcast",
        }),
      });

      const result = await response.json();

      if (!result.success) {
        // Log failure
        await supabase.from("notification_log").insert({
          user_ids: [],
          category: "admin_broadcast",
          title: input.title,
          body: input.body,
          data: { segments: input.segments, sent_by: user.id },
          status: "failed",
          error: result.error || "Unknown error",
        });
        throw new Error(result.error || "Failed to send notification");
      }

      // Log success
      await supabase.from("notification_log").insert({
        user_ids: [],
        category: "admin_broadcast",
        title: input.title,
        body: input.body,
        data: {
          segments: input.segments,
          sent_by: user.id,
          notification_id: result.notification_id,
        },
        status: "sent",
        sent_at: new Date().toISOString(),
      });

      invalidate.adminEmail();

      return { recipients: result.recipients as number };
    },
    { action: "sendPushNotification" },
  );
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
