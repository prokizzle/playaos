"use client";

import { Card } from "@playaos/ui-kit";
import { Bell } from "lucide-react";

export function OneSignalSubscribe() {
  return (
    <Card
      title={
        <>
          <Bell className="h-5 w-5" /> Push Notifications
        </>
      }
    >
      <p className="text-base-content/60 text-sm">
        Get notified about important updates, announcements, and reminders.
      </p>
      <div className="onesignal-customlink-container mt-2" />
    </Card>
  );
}
