"use client";

import { useRealtimeApplicationActivity } from "@/hooks/use-realtime-application-activity";

import type { ActivityItem } from "../message-actions";
import { ActivityFeed } from "./activity-feed";

interface ActivityFeedWrapperProps {
  initialActivity: ActivityItem[];
  applicationId: string;
}

export function ActivityFeedWrapper({ initialActivity, applicationId }: ActivityFeedWrapperProps) {
  // TODO: Type mismatch — raw Realtime audit_log rows from Supabase do not include the enriched
  // fields that ActivityItem requires (e.g. `type`, `timestamp`, `actor_name`). The Realtime hook
  // currently only serves as a trigger for new entries; `initialActivity` (server-enriched) is the
  // authoritative data source. Until a refresh mechanism is wired up, newly inserted rows from
  // Realtime will lack the enriched shape and will be cast unsafely below.
  const activity = useRealtimeApplicationActivity({
    applicationId,
    // ActivityItem satisfies the ActivityEntry shape (has `id`); cast to satisfy the hook's internal type
    initialData: initialActivity as unknown as { id: string; [key: string]: unknown }[],
  });

  return <ActivityFeed items={activity as unknown as ActivityItem[]} />;
}
