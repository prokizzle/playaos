"use client";

import { useCallback, useEffect, useRef } from "react";

import type { SupabaseClient } from "@supabase/supabase-js";

import { logError } from "@/lib/errors/logger";
import { usePlayaosBackend } from "@/lib/playaos/backend-context";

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
  const backend = usePlayaosBackend();
  const active = useRef(true);
  const request = useRef<AbortController | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const refresh = useCallback(async () => {
    if (!navigator.onLine) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const response = await fetch("/api/notifications/inbox", { cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error(`Failed to refresh notifications: ${response.status}`);
    const notifications: Array<{
      id: string;
      title: string;
      body: string;
      category: string;
      data?: { link?: string } | null;
    }> = await response.json();
    if (!active.current || controller.signal.aborted) return;
    const previous = seen.current;
    seen.current = new Set(notifications.map((notification) => notification.id));
    if (!previous) return;
    for (const notification of [...notifications].reverse()) {
      if (!previous.has(notification.id))
        onNotification({
          title: notification.title,
          body: notification.body,
          category: notification.category,
          link: notification.data?.link,
        });
    }
  }, [onNotification]);
  useEffect(() => {
    if (backend !== "playaos") return;
    active.current = true;
    if (document.visibilityState === "visible")
      void refresh().catch((error) => {
        if (!(error instanceof DOMException && error.name === "AbortError"))
          logError(error, { action: "notificationInbox" });
      });
    const onVisibility = () => {
      if (document.visibilityState !== "visible") request.current?.abort();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      active.current = false;
      request.current?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [backend, refresh]);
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
    refresh,
  });
}
