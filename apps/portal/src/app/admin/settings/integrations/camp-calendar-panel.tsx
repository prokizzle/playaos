"use client";

import { useCallback, useEffect, useState } from "react";

import type { GoogleCalendar } from "@playa-os/portal-data/google/calendar";
import { Calendar, Check, Loader2, Plus } from "lucide-react";

export interface CampCalendarPanelActions {
  getCampCalendarConfig: () => Promise<{ id: string; name: string } | null>;
  saveCampCalendar: (calendarId: string, calendarName: string) => Promise<{ success: boolean; error?: string }>;
  createAndSaveCampCalendar: (
    calendarName: string,
  ) => Promise<{ success: boolean; data?: { id: string; name: string }; error?: string }>;
  getWritableCalendars: () => Promise<{ success: boolean; data?: GoogleCalendar[]; error?: string }>;
}

interface CampCalendarPanelProps {
  actions: CampCalendarPanelActions;
  isSuperAdmin: boolean;
  initialConfig: { id: string; name: string } | null;
}

export function CampCalendarPanel({ actions, isSuperAdmin, initialConfig }: CampCalendarPanelProps) {
  const [config, setConfig] = useState(initialConfig);
  const [calendars, setCalendars] = useState<GoogleCalendar[]>([]);
  const [selectedCalId, setSelectedCalId] = useState("");
  const [newCalendarName, setNewCalendarName] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadCalendars = useCallback(async () => {
    setLoading(true);
    try {
      const result = await actions.getWritableCalendars();
      if (result.success && result.data) {
        setCalendars(result.data);
      } else {
        setError(result.error ?? "Failed to load calendars");
      }
    } catch {
      setError("Failed to load calendars");
    } finally {
      setLoading(false);
    }
  }, [actions]);

  useEffect(() => {
    if (!config && isSuperAdmin) {
      loadCalendars();
    }
  }, [config, isSuperAdmin, loadCalendars]);

  async function handleSaveExisting() {
    if (!selectedCalId) return;
    const cal = calendars.find((c) => c.id === selectedCalId);
    if (!cal) return;

    setSaving(true);
    setError(null);
    try {
      const result = await actions.saveCampCalendar(cal.id, cal.summary);
      if (result.success) {
        setConfig({ id: cal.id, name: cal.summary });
        setChanging(false);
      } else {
        setError(result.error ?? "Failed to save");
      }
    } catch {
      setError("Failed to save calendar");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateNew() {
    if (!newCalendarName.trim()) return;

    setSaving(true);
    setError(null);
    try {
      const result = await actions.createAndSaveCampCalendar(newCalendarName.trim());
      if (result.success && result.data) {
        setConfig({ id: result.data.id, name: result.data.name });
        setChanging(false);
        setNewCalendarName("");
      } else {
        setError(result.error ?? "Failed to create calendar");
      }
    } catch {
      setError("Failed to create calendar");
    } finally {
      setSaving(false);
    }
  }

  // Read-only state for non-super-admins
  if (!isSuperAdmin) {
    if (config) {
      return (
        <div className="flex items-center gap-3">
          <Calendar className="h-5 w-5 text-success" />
          <div>
            <p className="font-medium">{config.name}</p>
            <p className="text-base-content/60 text-sm">Camp calendar configured</p>
          </div>
        </div>
      );
    }
    return (
      <p className="text-base-content/60 text-sm">No camp calendar configured. Contact a super admin to set up.</p>
    );
  }

  // Configured state — show current config with change option
  if (config && !changing) {
    return (
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Check className="h-5 w-5 text-success" />
          <div>
            <p className="font-medium">{config.name}</p>
            <p className="text-base-content/60 text-sm">Camp calendar is configured</p>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            setChanging(true);
            loadCalendars();
          }}
        >
          Change
        </button>
      </div>
    );
  }

  // Loading state
  if (loading) {
    return (
      <div className="flex items-center gap-2 text-base-content/60">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading calendars...
      </div>
    );
  }

  // Unconfigured / changing state — show selector + create
  return (
    <div className="space-y-4">
      {error && (
        <div className="alert alert-error alert-sm">
          <span>{error}</span>
        </div>
      )}

      {/* Select existing calendar */}
      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="camp-cal-select">
          Select an existing calendar
        </label>
        <div className="flex gap-2">
          <select
            id="camp-cal-select"
            className="select select-bordered flex-1"
            value={selectedCalId}
            onChange={(e) => setSelectedCalId(e.target.value)}
            disabled={saving}
          >
            <option value="">Choose a calendar...</option>
            {calendars.map((cal) => (
              <option key={cal.id} value={cal.id}>
                {cal.summary}
                {cal.primary ? " (Primary)" : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!selectedCalId || saving}
            onClick={handleSaveExisting}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
          </button>
        </div>
      </fieldset>

      <div className="divider text-sm">or</div>

      {/* Create new calendar */}
      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor="new-cal-name">
          Create a new camp calendar
        </label>
        <div className="flex gap-2">
          <input
            id="new-cal-name"
            type="text"
            className="input input-bordered flex-1"
            placeholder="e.g. Waffles & House 2026"
            value={newCalendarName}
            onChange={(e) => setNewCalendarName(e.target.value)}
            disabled={saving}
          />
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={!newCalendarName.trim() || saving}
            onClick={handleCreateNew}
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <Plus className="h-4 w-4" /> Create
              </>
            )}
          </button>
        </div>
      </fieldset>

      {changing && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setChanging(false)} disabled={saving}>
          Cancel
        </button>
      )}
    </div>
  );
}
