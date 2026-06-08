"use client";

import { useEffect, useRef, useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { useFeatureFlag } from "@playa-os/portal-data/firebase/feature-flags";

import { updateSchedulingType } from "./actions";

type SchedulingType = "google" | "external" | "manual";

interface SchedulingTypeToggleProps {
  currentType: SchedulingType;
}

export function SchedulingTypeToggle({ currentType }: SchedulingTypeToggleProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const isMigrating = useRef(false);
  const googleCalendarEnabled = useFeatureFlag("google_calendar_scheduling");

  // If Google is disabled by the gate but currently selected, switch to manual.
  // Uses a ref so this auto-migration doesn't disable the radio inputs.
  useEffect(() => {
    if (!googleCalendarEnabled && currentType === "google") {
      isMigrating.current = true;
      startTransition(async () => {
        await updateSchedulingType("manual");
        isMigrating.current = false;
        router.refresh();
      });
    }
  }, [googleCalendarEnabled, currentType, router]);

  // Only disable inputs for user-initiated changes, not auto-migration
  const isUserPending = isPending && !isMigrating.current;

  const handleChange = (type: SchedulingType) => {
    if (type === currentType) return;
    setError(null);

    startTransition(async () => {
      const result = await updateSchedulingType(type);
      if (!result.success) {
        setError(result.error ?? "Failed to update scheduling type");
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="relative space-y-4">
      {error && (
        <div role="alert" className="alert alert-error">
          <span>{error}</span>
        </div>
      )}
      <div className="flex flex-col gap-4 sm:flex-row">
        {googleCalendarEnabled && (
          <label
            className={`flex flex-1 cursor-pointer items-start gap-4 rounded-lg border-2 p-4 transition-colors ${
              currentType === "google" ? "border-primary bg-primary/5" : "border-base-300 hover:border-base-content/30"
            } ${isUserPending ? "pointer-events-none opacity-50" : ""}`}
          >
            <input
              type="radio"
              name="scheduling-type"
              value="google"
              checked={currentType === "google"}
              onChange={() => handleChange("google")}
              className="radio radio-primary mt-1"
              disabled={isUserPending}
            />
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <title>Google Calendar</title>
                  <path
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    fill="#4285F4"
                  />
                  <path
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    fill="#34A853"
                  />
                  <path
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    fill="#FBBC05"
                  />
                  <path
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    fill="#EA4335"
                  />
                </svg>
                <span className="font-medium">Google Calendar</span>
              </div>
              <p className="mt-1 text-base-content/60 text-sm">
                Connect your Google Calendar to automatically sync availability and create vibe check events with Google
                Meet.
              </p>
            </div>
          </label>
        )}

        <label
          className={`flex flex-1 cursor-pointer items-start gap-4 rounded-lg border-2 p-4 transition-colors ${
            currentType === "external" ? "border-primary bg-primary/5" : "border-base-300 hover:border-base-content/30"
          } ${isUserPending ? "pointer-events-none opacity-50" : ""}`}
        >
          <input
            type="radio"
            name="scheduling-type"
            value="external"
            checked={currentType === "external"}
            onChange={() => handleChange("external")}
            className="radio radio-primary mt-1"
            disabled={isUserPending}
          />
          <div className="flex-1">
            <div className="flex items-center gap-2">
              <svg
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.5}
                stroke="currentColor"
                aria-hidden="true"
              >
                <title>Scheduling link</title>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244"
                />
              </svg>
              <span className="font-medium">Scheduling Link</span>
            </div>
            <p className="mt-1 text-base-content/60 text-sm">
              Use your own scheduling tool like Calendly, Cal.com, or any other booking service.
            </p>
          </div>
        </label>

        <label
          className={`flex flex-1 cursor-pointer items-start gap-4 rounded-lg border-2 p-4 transition-colors ${
            currentType === "manual" ? "border-primary bg-primary/5" : "border-base-300 hover:border-base-content/30"
          } ${isUserPending ? "pointer-events-none opacity-50" : ""}`}
        >
          <input
            type="radio"
            name="scheduling-type"
            value="manual"
            checked={currentType === "manual"}
            onChange={() => handleChange("manual")}
            className="radio radio-primary mt-1"
            disabled={isUserPending}
          />
          <div className="flex-1">
            <div className="flex items-center gap-2">
              <svg
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.5}
                stroke="currentColor"
                aria-hidden="true"
              >
                <title>Email</title>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75"
                />
              </svg>
              <span className="font-medium">Reply to Schedule</span>
            </div>
            <p className="mt-1 text-base-content/60 text-sm">
              Applicants reply to the invite email with their availability. Replies are forwarded to you.
            </p>
          </div>
        </label>

        {isUserPending && (
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="loading loading-spinner loading-md" />
          </div>
        )}
      </div>
    </div>
  );
}
