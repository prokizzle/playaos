"use client";

import { useRealtimeTable } from "./use-realtime-table";

interface Notification {
  id: string;
  [key: string]: unknown;
}

interface UseRealtimeNotificationsOptions {
  /** Camp currently being viewed; scopes delivery to it. */
  orgId?: string;
  initialData: Notification[];
  enabled?: boolean;
}

/**
 * Live notification updates via Supabase Realtime.
 * Replaces usePollNotifications (was 15s polling interval).
 */
export function useRealtimeNotifications({ initialData, enabled = true, orgId }: UseRealtimeNotificationsOptions) {
  return useRealtimeTable<Notification>({
    table: "notification_log",
    initialData,
    enabled,
    // Scopes delivery to the camp being viewed. RLS already restricts rows to ones this
    // member is a recipient of, but it cannot know WHICH camp the browser is on — session
    // tokens carry no org claim (ADR-024/061) — so a multi-camp member would otherwise be
    // toasted about a camp they are not currently looking at.
    filter: orgId ? { column: "org_id", value: orgId } : undefined,
  });
}
