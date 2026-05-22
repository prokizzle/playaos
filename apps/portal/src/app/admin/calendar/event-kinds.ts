export type CalendarEventKind = "birthday" | "travel" | null;

export function getCalendarEventKind(summary: string): CalendarEventKind {
  const normalized = summary.trim().toLowerCase();

  if (normalized.startsWith("🎂") || normalized.endsWith(" birthday") || normalized.includes("'s birthday")) {
    return "birthday";
  }

  if (
    normalized.startsWith("🚗") ||
    normalized.startsWith("👋") ||
    normalized.endsWith(" arrives") ||
    normalized.endsWith(" departs")
  ) {
    return "travel";
  }

  return null;
}
