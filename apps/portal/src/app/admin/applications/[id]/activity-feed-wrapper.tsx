"use client";

import { useRealtimeRefresh } from "@/hooks/use-realtime-refresh";

import type { ActivityItem } from "../message-actions";
import { ActivityFeed } from "./activity-feed";

interface ActivityFeedWrapperProps {
  initialActivity: ActivityItem[];
  loadError?: boolean;
  applicationId: string;
}

/**
 * Wraps ActivityFeed with Supabase Realtime subscriptions.
 *
 * Subscribes to both application_audit_logs (activity feed) and applications
 * (status changes). On any change, triggers router.refresh() to re-run the
 * Server Component and get fresh enriched data.
 *
 * This "signal" pattern avoids the unsafe cast from raw Realtime rows to
 * enriched ActivityItem (which requires server-side joins).
 */
export function ActivityFeedWrapper({ initialActivity, loadError = false, applicationId }: ActivityFeedWrapperProps) {
  useRealtimeRefresh({
    tables: [
      { table: "application_audit_logs", filter: { column: "application_id", value: applicationId } },
      { table: "applications", filter: { column: "id", value: applicationId } },
      { table: "interview_bookings", filter: { column: "application_id", value: applicationId } },
    ],
  });

  return <ActivityFeed items={initialActivity} loadError={loadError} />;
}
