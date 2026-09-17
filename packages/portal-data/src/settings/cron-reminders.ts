/**
 * @deprecated PLA-1214 replaced the master camp_settings toggle with per-type
 * `reminder_settings`. Re-exports remain only so stale imports fail loudly at
 * call sites that still expect a boolean master switch — prefer
 * `@playa-os/portal-data/settings/reminder-settings`.
 */

export {
  getEnabledReminderTypes,
  isReminderType,
  listReminderSettings,
  REMINDER_TYPES,
  type ReminderType,
  reminderTypeLabel,
  setReminderSetting,
} from "./reminder-settings";
