"use client";

import { useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";

export type AdminNotificationPrefs = {
  applications: boolean;
  payments: boolean;
  shifts: boolean;
  logistics: boolean;
};

export interface AdminNotificationPreferencesProps {
  prefs: AdminNotificationPrefs;
  onUpdate: (prefs: AdminNotificationPrefs) => Promise<Result<void>>;
}

const NOTIFICATION_TYPES = [
  {
    key: "applications" as const,
    label: "Applications",
    description: "New applications, status changes, vibe checks",
  },
  {
    key: "payments" as const,
    label: "Payments",
    description: "Payment received, failed, dues reminders",
  },
  {
    key: "shifts" as const,
    label: "Shifts & Scheduling",
    description: "Coverage gaps, no-shows, schedule changes",
  },
  {
    key: "logistics" as const,
    label: "Logistics & Travel",
    description: "Shelter changes, arrival/departure date updates",
  },
];

export function AdminNotificationPreferences({ prefs, onUpdate }: AdminNotificationPreferencesProps) {
  const [localPrefs, setLocalPrefs] = useState(prefs);
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleToggle(key: keyof AdminNotificationPrefs) {
    setLoading(key);
    setError(null);

    const newPrefs = { ...localPrefs, [key]: !localPrefs[key] };
    const result = await onUpdate(newPrefs);

    if (!result.success) {
      setError(result.error);
    } else {
      setLocalPrefs(newPrefs);
    }

    setLoading(null);
  }

  return (
    <div className="card border border-base-300 bg-base-100 shadow-sm">
      <div className="card-body">
        <h3 className="card-title text-lg">Admin Notifications</h3>
        <p className="text-base-content/60 text-sm">Choose which admin emails you receive</p>

        {error && (
          <div role="alert" className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <div className="mt-4 space-y-3">
          {NOTIFICATION_TYPES.map(({ key, label, description }) => (
            <label key={key} className="flex cursor-pointer items-center justify-between">
              <div>
                <p className="font-medium">{label}</p>
                <p className="text-base-content/60 text-sm">{description}</p>
              </div>
              <input
                type="checkbox"
                className={`toggle toggle-primary ${loading === key ? "opacity-50" : ""}`}
                checked={localPrefs[key]}
                onChange={() => handleToggle(key)}
                disabled={loading !== null}
              />
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
