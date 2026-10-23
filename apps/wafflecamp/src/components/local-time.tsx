"use client";

import { useEffect, useState } from "react";

interface LocalTimeProps {
  /** UTC date string (ISO 8601) */
  dateString: string;
  /** Optional end time for a range display (e.g., "9:30 AM – 10:15 AM") */
  endDateString?: string;
  /** Override default format options */
  options?: Intl.DateTimeFormatOptions;
}

const defaultOptions: Intl.DateTimeFormatOptions = {
  weekday: "long",
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
};

const timeOnlyOptions: Intl.DateTimeFormatOptions = {
  hour: "numeric",
  minute: "2-digit",
};

/**
 * Client-side datetime formatter that renders in the viewer's browser timezone.
 * Use instead of server-side date-fns `format()` which renders in UTC on Vercel.
 *
 * Renders nothing during SSR to avoid hydration mismatch, then shows the
 * formatted time after mount.
 *
 * Supports optional time ranges: "Friday, March 20, 2026 at 9:30 AM – 10:15 AM PDT"
 */
export function LocalTime({ dateString, endDateString, options }: LocalTimeProps) {
  const [formatted, setFormatted] = useState("");

  useEffect(() => {
    const opts = options ?? defaultOptions;
    const start = new Date(dateString);
    const startStr = start.toLocaleString("en-US", opts);

    if (endDateString) {
      const end = new Date(endDateString);
      const endStr = end.toLocaleString("en-US", timeOnlyOptions);
      setFormatted(`${startStr} – ${endStr}`);
    } else {
      setFormatted(startStr);
    }
  }, [dateString, endDateString, options]);

  if (!formatted) return null;

  return <>{formatted}</>;
}
