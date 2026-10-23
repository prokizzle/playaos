"use client";

import { useEffect, useState } from "react";

import { CalendarCheck, ExternalLink, Loader2, PlusCircle } from "lucide-react";

import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";
import type { GoogleCalendar } from "@/lib/google/calendar";

import type { CampCalendarConfig } from "./camp-calendar-actions";

export interface CampCalendarPanelActions {
  getWritableCalendars: () => Promise<Result<GoogleCalendar[]>>;
  saveCampCalendar: (id: string, name: string) => Promise<Result<void>>;
  createAndSaveCampCalendar: () => Promise<Result<CampCalendarConfig>>;
}

interface Props {
  currentConfig: CampCalendarConfig | null;
  isSuperAdmin: boolean;
  actions: CampCalendarPanelActions;
}

export function CampCalendarPanel({ currentConfig, isSuperAdmin, actions }: Props) {
  const [config, setConfig] = useState(currentConfig);
  const [showSelector, setShowSelector] = useState(false);
  const [calendars, setCalendars] = useState<GoogleCalendar[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (showSelector && calendars.length === 0) {
      actions.getWritableCalendars().then((result) => {
        if (result.success) {
          setCalendars(result.data);
          setSelectedId(result.data[0]?.id ?? "");
        }
      });
    }
  }, [showSelector, calendars.length, actions]);

  async function handleSave() {
    const cal = calendars.find((c) => c.id === selectedId);
    if (!cal) return;
    setSaving(true);
    setError(null);
    const result = await actions.saveCampCalendar(cal.id, cal.summary);
    setSaving(false);
    if (result.success) {
      setConfig({ id: cal.id, name: cal.summary });
      setShowSelector(false);
    } else {
      setError(result.error);
      logError(result.error, { action: "saveCampCalendar" });
    }
  }

  async function handleCreate() {
    setCreating(true);
    setError(null);
    const result = await actions.createAndSaveCampCalendar();
    setCreating(false);
    if (result.success) {
      setConfig(result.data);
    } else {
      setError(result.error);
      logError(result.error, { action: "createAndSaveCampCalendar" });
    }
  }

  const calendarUrl = config ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(config.id)}` : null;

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body gap-4">
        <div className="flex items-start justify-between">
          <div>
            <h3 className="font-semibold text-base-content">Camp Calendar</h3>
            <p className="mt-0.5 text-base-content/70 text-sm">
              The shared Google Calendar for all camp events. Used by the Calendar page.
            </p>
          </div>
          {config && (
            <span className="badge badge-success gap-1">
              <CalendarCheck className="h-3 w-3" />
              Configured
            </span>
          )}
        </div>

        {error && (
          <div role="alert" className="alert alert-error py-2 text-sm">
            {error}
          </div>
        )}

        {config && !showSelector && (
          <div className="flex items-center justify-between rounded-lg bg-base-200 px-3 py-2">
            <div className="flex items-center gap-2">
              <CalendarCheck className="h-4 w-4 text-success" />
              <span className="font-medium text-sm">{config.name}</span>
            </div>
            <div className="flex items-center gap-2">
              {calendarUrl && (
                <a href={calendarUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-xs">
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {isSuperAdmin && (
                <button type="button" className="btn btn-ghost btn-xs" onClick={() => setShowSelector(true)}>
                  Change
                </button>
              )}
            </div>
          </div>
        )}

        {!config && (
          <p className="text-base-content/60 text-sm italic">
            {isSuperAdmin
              ? "No camp calendar configured. Choose an existing calendar or create a new one."
              : "No camp calendar configured. Contact a super-admin to configure the camp calendar."}
          </p>
        )}

        {isSuperAdmin && (!config || showSelector) && (
          <div className="space-y-3">
            {!showSelector && (
              <button type="button" className="btn btn-outline btn-sm w-full" onClick={() => setShowSelector(true)}>
                Select existing calendar
              </button>
            )}

            {showSelector && (
              <div className="space-y-2">
                {calendars.length === 0 ? (
                  <div className="flex items-center gap-2 text-base-content/60 text-sm">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading calendars…
                  </div>
                ) : (
                  <>
                    <fieldset className="fieldset">
                      <legend className="fieldset-legend text-base-content text-sm">Select calendar</legend>
                      <select
                        className="select select-bordered w-full bg-base-200"
                        value={selectedId}
                        onChange={(e) => setSelectedId(e.target.value)}
                      >
                        {calendars.map((cal) => (
                          <option key={cal.id} value={cal.id}>
                            {cal.summary}
                            {cal.primary ? " (Primary)" : ""}
                          </option>
                        ))}
                      </select>
                    </fieldset>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleSave}
                        disabled={saving || !selectedId}
                      >
                        {saving ? (
                          <>
                            <Loader2 className="h-3 w-3 animate-spin" />
                            Saving…
                          </>
                        ) : (
                          "Save"
                        )}
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setShowSelector(false)}
                        disabled={saving}
                      >
                        Cancel
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="divider text-base-content/40 text-xs">or</div>

            <button type="button" className="btn btn-outline btn-sm w-full" onClick={handleCreate} disabled={creating}>
              {creating ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Creating…
                </>
              ) : (
                <>
                  <PlusCircle className="h-4 w-4" />
                  Create new &quot;Waffles &amp; House&quot; calendar
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
