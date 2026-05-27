"use client";

import { Card } from "@playaos/ui-kit";
import { Bell } from "lucide-react";

export function OneSignalSubscribe() {
  return (
    <Card
      className="shadow-sm"
      title={
        <span className="flex items-center gap-2">
          <Bell className="h-5 w-5" />
          Push Notifications
        </span>
      }
    >
      <p className="text-base-content/60 text-sm">
        Get notified about important updates, announcements, and reminders.
      </p>
      <div className="onesignal-customlink-container mt-2" />
    </Card>
  );
}
