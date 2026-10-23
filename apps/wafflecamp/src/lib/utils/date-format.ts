/** Format a YYYY-MM-DD string as "Mon, Jan 1" (short weekday + month + day). */
export function formatShortDate(dateStr: string): string {
  if (!dateStr) return "—";
  const date = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

/** Format a YYYY-MM-DD string as "Jan 1" (month + day only, for compact/mobile contexts). */
export function formatCompactDate(dateStr: string): string {
  if (!dateStr) return "—";
  const date = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
