"use client";

import { usePollApplicationActivity } from "@/hooks/use-poll-application-activity";

import type { ActivityItem } from "../message-actions";
import { ActivityFeed } from "./activity-feed";

interface ActivityFeedWrapperProps {
  initialActivity: ActivityItem[];
  applicationId: string;
}

export function ActivityFeedWrapper({ initialActivity, applicationId }: ActivityFeedWrapperProps) {
  // Poll for application activity changes in the background
  usePollApplicationActivity({ applicationId });

  return <ActivityFeed items={initialActivity} />;
}
