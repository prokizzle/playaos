"use client";

import { useState, useTransition } from "react";

import { Calendar, Car } from "lucide-react";

import type { Result } from "@/lib/errors/result";

export interface SyncPanelActions {
  syncBirthdays: (calendarId: string) => Promise<Result<{ created: number; failed?: number }>>;
  syncTravelDates: (calendarId: string) => Promise<Result<{ created: number; failed?: number }>>;
}

interface SyncPanelProps {
  calendarId: string;
  actions: SyncPanelActions;
}

export function SyncPanel({ calendarId, actions }: SyncPanelProps) {
  const [isPending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [activeSync, setActiveSync] = useState<string | null>(null);

  function handleSyncBirthdays() {
    if (!confirm("This will create birthday events for all attending members. Continue?")) return;

    setActiveSync("birthdays");
    startTransition(async () => {
      const result = await actions.syncBirthdays(calendarId);
      if (result.success) {
        setMessage({ type: "success", text: `Created ${result.data.created} birthday events.` });
      } else {
        setMessage({ type: "error", text: result.error });
      }
      setActiveSync(null);
    });
  }

  function handleSyncTravel() {
    if (!confirm("This will create arrival/departure events for all attending members. Continue?")) return;

    setActiveSync("travel");
    startTransition(async () => {
      const result = await actions.syncTravelDates(calendarId);
      if (result.success) {
        setMessage({ type: "success", text: `Created ${result.data.created} travel events.` });
      } else {
        setMessage({ type: "error", text: result.error });
      }
      setActiveSync(null);
    });
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body gap-4">
        <h3 className="font-semibold">Sync to Calendar</h3>
        <p className="text-base-content/60 text-sm">
          Bulk-create events from member profile data. Events are added to the selected calendar.
        </p>

        {message && (
          <div className={`alert ${message.type === "success" ? "alert-success" : "alert-error"} py-2 text-sm`}>
            {message.text}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={handleSyncBirthdays} disabled={isPending} className="btn btn-outline btn-sm">
            {activeSync === "birthdays" ? (
              "Syncing..."
            ) : (
              <>
                <Calendar className="h-4 w-4" />
                Sync Birthdays
              </>
            )}
          </button>

          <button type="button" onClick={handleSyncTravel} disabled={isPending} className="btn btn-outline btn-sm">
            {activeSync === "travel" ? (
              "Syncing..."
            ) : (
              <>
                <Car className="h-4 w-4" />
                Sync Travel Dates
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
