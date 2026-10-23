"use client";

import { useCallback, useEffect, useState } from "react";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { ActivityItem } from "@/app/(portal)/admin/applications/message-actions";
import { usePlayaosBackend } from "@/lib/playaos/backend-context";

import { useRealtimeChannel } from "./use-realtime-channel";

interface UseRealtimeApplicationActivityOptions {
  initialActivity: ActivityItem[];
  applicationId: string;
}

export function useRealtimeApplicationActivity({
  initialActivity,
  applicationId,
}: UseRealtimeApplicationActivityOptions) {
  const [activity, setActivity] = useState<ActivityItem[]>(initialActivity);

  const backend = usePlayaosBackend();
  useEffect(() => {
    if (backend === "playaos") setActivity(initialActivity);
  }, [initialActivity, backend]);

  const createChannel = useCallback(
    (supabase: SupabaseClient) =>
      supabase
        .channel(`application-activity-${applicationId}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "application_audit_logs",
            filter: `application_id=eq.${applicationId}`,
          },
          async (payload) => {
            const row = payload.new as {
              id: string;
              action: string;
              details: Record<string, unknown> | null;
              created_at: string;
              actor_user_id: string | null;
            };

            let actorName = "System";
            if (row.actor_user_id) {
              const { data: profile } = await supabase
                .from("profiles")
                .select("name")
                .eq("id", row.actor_user_id)
                .single();
              actorName = profile?.name ?? "Unknown";
            }

            const newItem: ActivityItem = {
              id: row.id,
              type: "audit",
              timestamp: row.created_at,
              action: row.action,
              details: (row.details as Record<string, unknown>) ?? undefined,
              actor_name: actorName,
            };

            setActivity((prev) => {
              if (prev.some((item) => item.id === newItem.id)) return prev;
              return [newItem, ...prev];
            });
          },
        )
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "application_messages",
            filter: `application_id=eq.${applicationId}`,
          },
          async (payload) => {
            const row = payload.new as {
              id: string;
              direction: string;
              subject: string;
              body: string;
              from_email: string;
              sent_at: string;
              sender_user_id: string | null;
            };

            let actorName = row.from_email;
            if (row.sender_user_id) {
              const { data: profile } = await supabase
                .from("profiles")
                .select("name")
                .eq("id", row.sender_user_id)
                .single();
              actorName = profile?.name ?? row.from_email;
            }

            const newItem: ActivityItem = {
              id: row.id,
              type: "message",
              timestamp: row.sent_at,
              direction: row.direction as "inbound" | "outbound",
              subject: row.subject,
              body: row.body,
              from_email: row.from_email,
              actor_name: actorName,
            };

            setActivity((prev) => {
              if (prev.some((item) => item.id === newItem.id)) return prev;
              return [newItem, ...prev];
            });
          },
        ),
    [applicationId],
  );

  useRealtimeChannel({
    name: `application-activity-${applicationId}`,
    createChannel,
    deps: [applicationId],
  });

  return { activity };
}
