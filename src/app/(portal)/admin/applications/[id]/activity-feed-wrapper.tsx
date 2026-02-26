"use client";

import { useRealtimeApplicationActivity } from "@/hooks/use-realtime-application-activity";

import type { ActivityItem } from "../message-actions";
import { ActivityFeed } from "./activity-feed";

interface ActivityFeedWrapperProps {
  initialActivity: ActivityItem[];
  applicationId: string;
}

export function ActivityFeedWrapper({ initialActivity, applicationId }: ActivityFeedWrapperProps) {
  const { activity } = useRealtimeApplicationActivity({ initialActivity, applicationId });
  return <ActivityFeed items={activity} />;
}
