const dayFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

/** "Aug 24, 2031" for an ISO date, read as a calendar day (UTC) so it never shifts a day. */
export function formatDay(date: string): string {
  const time = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(time) ? dayFormat.format(time) : date;
}

/** "Aug 24 – Sep 1, 2031", a single day, or "Dates to be announced". */
export function formatRange(start: string | null, end: string | null): string {
  if (!start) return "Dates to be announced";
  if (!end || end.slice(0, 10) === start.slice(0, 10)) return formatDay(start);
  return `${formatDay(start)} – ${formatDay(end)}`;
}
