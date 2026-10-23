export const isRealIsoDate = (value: string): boolean => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};

// WaffleCamp applications are evaluated on the event/business timezone, so client and server validation agree.
const APPLICATION_DATE_TIME_ZONE = "America/Los_Angeles";

const getCurrentDateInTimeZone = (timeZone: string): string => {
  const parts = new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    month: "2-digit",
    timeZone,
    year: "numeric",
  }).formatToParts(new Date());

  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  const day = parts.find((part) => part.type === "day")?.value ?? "";

  return `${year}-${month}-${day}`;
};

export const isFutureIsoDate = (value: string): boolean => {
  if (!isRealIsoDate(value)) return false;

  return value > getCurrentDateInTimeZone(APPLICATION_DATE_TIME_ZONE);
};
