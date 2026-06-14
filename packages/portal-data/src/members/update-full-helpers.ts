import type { MemberFullUpdateCampYearFields } from "./update-full-types";

export function hasCampYearFieldUpdates(
  fields: MemberFullUpdateCampYearFields | undefined,
): fields is MemberFullUpdateCampYearFields {
  return fields !== undefined && Object.keys(fields).length > 0;
}

export function getCurrentCampYear(date = new Date()): number {
  return date.getFullYear();
}
