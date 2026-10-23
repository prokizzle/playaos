/** Admin email category toggles and shift coverage alerts (stored as JSON on `profiles`). */
export interface AdminNotificationPrefs {
  applications: boolean;
  payments: boolean;
  shifts: boolean;
  logistics: boolean;
  /** Shift understaffing / coverage gap proactive alerts — default off unless enabled. */
  shiftCoverageAlerts: boolean;
}

/** Defaults when prefs are absent or malformed. Logistics and coverage alerts are opt-in (`false`). */
const DEFAULT_ADMIN_NOTIFICATION_PREFS: AdminNotificationPrefs = {
  applications: true,
  payments: true,
  shifts: true,
  logistics: false,
  shiftCoverageAlerts: false,
};

/**
 * Normalize stored JSONB into a full prefs object with safe defaults.
 * Unknown keys from the DB are ignored. `logistics` and `shiftCoverageAlerts` default to **false** (opt-in).
 */
export function mergeAdminNotificationPrefs(raw: unknown): AdminNotificationPrefs {
  const obj = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};

  function bool(key: keyof AdminNotificationPrefs, fall: boolean): boolean {
    const v = obj[key as string];
    return typeof v === "boolean" ? v : fall;
  }

  return {
    applications: bool("applications", DEFAULT_ADMIN_NOTIFICATION_PREFS.applications),
    payments: bool("payments", DEFAULT_ADMIN_NOTIFICATION_PREFS.payments),
    shifts: bool("shifts", DEFAULT_ADMIN_NOTIFICATION_PREFS.shifts),
    logistics: bool("logistics", DEFAULT_ADMIN_NOTIFICATION_PREFS.logistics),
    shiftCoverageAlerts: bool("shiftCoverageAlerts", DEFAULT_ADMIN_NOTIFICATION_PREFS.shiftCoverageAlerts),
  };
}

/** True when an admin opted in for shift coverage gap notices (future push/email pipelines). */
export function adminWantsShiftCoverageAlerts(storedPrefs: unknown): boolean {
  return mergeAdminNotificationPrefs(storedPrefs).shiftCoverageAlerts === true;
}
