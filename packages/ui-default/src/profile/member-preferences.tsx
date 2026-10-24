"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import type { AdminNotificationPrefs, MemberPreferences as Preferences } from "@playaos/api-client";

import { Card } from "../card.js";

export interface MemberPreferencesPatch {
  emailMarketingOptIn?: boolean;
  adminNotifications?: Partial<AdminNotificationPrefs>;
}
export interface MemberPreferencesProps {
  preferences: Preferences;
  /** Stable actor identity; change this when replacing the signed-in subject. */
  subjectKey?: string;
  /** Reject on write failure. Canonical reload failures are retried without repeating the write. */
  onSave: (patch: MemberPreferencesPatch) => Promise<void>;
  loadPreferences: () => Promise<Preferences>;
  modules?: { communication?: boolean; adminNotifications?: boolean };
  copy?: Partial<MemberPreferencesCopy>;
  className?: string;
}
export interface MemberPreferencesCopy {
  communicationTitle: string;
  requiredTitle: string;
  requiredDescription: string;
  requiredLabel: string;
  communityTitle: string;
  communityDescription: string;
  adminTitle: string;
  adminDescription: string;
  saved: string;
  saveError: string;
}
const DEFAULT_COPY: MemberPreferencesCopy = {
  communicationTitle: "Communication Preferences",
  requiredTitle: "Account & Application Updates",
  requiredDescription: "Status changes, payment confirmations, shift reminders",
  requiredLabel: "Required",
  communityTitle: "Community Updates",
  communityDescription: "Events, news, and announcements",
  adminTitle: "Admin Notifications",
  adminDescription: "Choose which admin emails you receive",
  saved: "Preferences saved",
  saveError: "Preferences could not be saved. Please try again.",
};
const ADMIN_OPTIONS: Array<{ key: keyof AdminNotificationPrefs; label: string; description: string }> = [
  { key: "applications", label: "Applications", description: "New applications, status changes, interviews" },
  { key: "payments", label: "Payments", description: "Payment received, failed, dues reminders" },
  { key: "shifts", label: "Shifts & Scheduling", description: "Shift assignments and general schedule notices" },
  {
    key: "shiftCoverageAlerts",
    label: "Shift coverage alerts",
    description: "When staffing drops below targets or urgent gaps appear (must be opted in)",
  },
  { key: "logistics", label: "Logistics & Travel", description: "Shelter changes, arrival/departure date updates" },
];
/** Response capability controls presentation; authorization remains at the authenticated API boundary. */
export function MemberPreferences({
  preferences,
  subjectKey,
  onSave,
  loadPreferences,
  modules = {},
  copy: overrides,
  className,
}: MemberPreferencesProps) {
  const [current, setCurrent] = useState(preferences);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ kind: "write" | "read"; message: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const [reloadPending, setReloadPending] = useState(false);
  const generation = useRef(0);
  const writing = useRef(false);
  const mounted = useRef(true);
  const subject = useRef(subjectKey);
  const reading = useRef<number | null>(null);
  const id = useId();
  const copy = { ...DEFAULT_COPY, ...overrides };
  useLayoutEffect(() => {
    const changedSubject = subject.current !== subjectKey;
    subject.current = subjectKey;
    generation.current++;
    reading.current = null;
    setCurrent(preferences);
    setReloadPending(false);
    setBusy(writing.current);
    setError((previous) => (changedSubject || previous?.kind !== "write" ? null : previous));
    setSaved(false);
  }, [preferences, subjectKey]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
    };
  }, []);
  async function reload(request: number) {
    reading.current = request;
    try {
      const next = await loadPreferences();
      if (request !== generation.current) return;
      setCurrent(next);
      setReloadPending(false);
      setSaved(true);
    } catch {
      if (request === generation.current) {
        setReloadPending(true);
        setError({
          kind: "read",
          message: "Preferences saved, but their current status could not be loaded. Please retry loading preferences.",
        });
      }
    } finally {
      if (request === generation.current) {
        reading.current = null;
        setBusy(false);
      }
    }
  }
  async function save(patch: MemberPreferencesPatch) {
    if (writing.current || reading.current !== null || reloadPending) return;
    writing.current = true;
    const writeSubject = subject.current;
    generation.current++;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await onSave(patch);
    } catch (cause) {
      if (mounted.current && writeSubject === subject.current)
        setError({ kind: "write", message: cause instanceof Error ? cause.message : copy.saveError });
      writing.current = false;
      setBusy(false);
      return;
    }
    writing.current = false;
    if (!mounted.current) return;
    if (writeSubject !== subject.current) {
      setBusy(false);
      return;
    }
    // A same-actor host snapshot during the write may predate the commit. Always
    // reconcile a successful write, even if that snapshot invalidated old reads.
    const readRequest = ++generation.current;
    setReloadPending(true);
    await reload(readRequest);
  }
  async function retryReload() {
    if (writing.current || reading.current !== null) return;
    const request = ++generation.current;
    setBusy(true);
    setError(null);
    await reload(request);
  }
  function toggle(label: string, description: string, checked: boolean, name: string, patch: MemberPreferencesPatch) {
    const inputId = `${id}-${name}`;
    return (
      <div className="flex items-center justify-between gap-4 py-2">
        <div>
          <label htmlFor={inputId} className="font-medium">
            {label}
          </label>
          <p id={`${inputId}-description`} className="text-base-content/60 text-sm">
            {description}
          </p>
        </div>
        <input
          id={inputId}
          type="checkbox"
          className="toggle toggle-primary"
          checked={checked}
          aria-describedby={`${inputId}-description`}
          disabled={busy || reloadPending}
          onChange={() => void save(patch)}
        />
      </div>
    );
  }
  return (
    <div className={className} aria-busy={busy}>
      {error && (
        <p role="alert" className="alert alert-error text-sm">
          {error.message}
        </p>
      )}
      {reloadPending && (
        <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => void retryReload()}>
          Retry loading preferences
        </button>
      )}
      {saved && (
        <p role="status" className="text-sm text-success">
          {copy.saved}
        </p>
      )}
      <div className="space-y-6">
        {modules.communication !== false && (
          <section aria-label={copy.communicationTitle}>
            <Card noPadding>
              <div className="card-body">
                <h2 className="card-title text-lg">{copy.communicationTitle}</h2>
                <div className="flex items-center justify-between gap-4 py-2">
                  <div>
                    <p className="font-medium">{copy.requiredTitle}</p>
                    <p className="text-base-content/60 text-sm">{copy.requiredDescription}</p>
                  </div>
                  <span className="badge badge-neutral">{copy.requiredLabel}</span>
                </div>
                <div className="divider my-1 before:bg-base-300 after:bg-base-300" />
                {toggle(copy.communityTitle, copy.communityDescription, current.emailMarketingOptIn, "community", {
                  emailMarketingOptIn: !current.emailMarketingOptIn,
                })}
              </div>
            </Card>
          </section>
        )}
        {modules.adminNotifications !== false && current.adminNotifications && (
          <section aria-label={copy.adminTitle}>
            <Card noPadding>
              <div className="card-body">
                <h2 className="card-title text-lg">{copy.adminTitle}</h2>
                <p className="text-base-content/60 text-sm">{copy.adminDescription}</p>
                {ADMIN_OPTIONS.map(({ key, label, description }) => (
                  <div key={key}>
                    {toggle(label, description, current.adminNotifications?.[key] ?? false, key, {
                      adminNotifications: { [key]: !current.adminNotifications?.[key] },
                    })}
                  </div>
                ))}
              </div>
            </Card>
          </section>
        )}
      </div>
    </div>
  );
}
