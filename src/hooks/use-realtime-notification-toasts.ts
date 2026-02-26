"use client";

import { useCallback } from "react";

import type { SupabaseClient } from "@supabase/supabase-js";

import { useRealtimeChannel } from "./use-realtime-channel";

interface NotificationPayload {
  title: string;
  body: string;
  category: string;
  link?: string;
}

interface UseRealtimeNotificationToastsOptions {
  role: "admin" | "member";
  onNotification: (payload: NotificationPayload) => void;
}

export function useRealtimeNotificationToasts({ role, onNotification }: UseRealtimeNotificationToastsOptions) {
  const createChannel = useCallback(
    (supabase: SupabaseClient) =>
      supabase.channel(`notifications:${role}`).on("broadcast", { event: "notify" }, (event) => {
        const payload = event.payload as NotificationPayload;
        if (payload?.title && payload?.body) {
          onNotification(payload);
        }
      }),
    [role, onNotification],
  );

  useRealtimeChannel({
    name: `notifications:${role}`,
    createChannel,
    deps: [role, onNotification],
  });
}
