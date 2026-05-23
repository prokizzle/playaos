"use client";

import { Bell } from "lucide-react";

export function OneSignalSubscribe() {
  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body">
        <h2 className="card-title flex items-center gap-2">
          <Bell className="h-5 w-5" />
          Push Notifications
        </h2>
        <p className="text-base-content/60 text-sm">
          Get notified about important updates, announcements, and reminders.
        </p>
        <div className="onesignal-customlink-container mt-2" />
      </div>
    </div>
  );
}
