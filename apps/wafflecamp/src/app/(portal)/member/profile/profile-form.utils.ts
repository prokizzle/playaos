import type { AttendanceResponse } from "@/lib/queries/camp-years";

const attendanceButtonBase = "btn btn-outline justify-start text-left text-sm";

export function getAttendanceButtonClass(
  current: AttendanceResponse | null | undefined,
  target: AttendanceResponse,
): string {
  if (target === "attending" && current === "attending") {
    return `${attendanceButtonBase} btn-success`;
  }
  if (target === "not_attending" && current === "not_attending") {
    return `${attendanceButtonBase} btn-error`;
  }
  if (target === "undecided" && (current === "undecided" || !current)) {
    return `${attendanceButtonBase} btn-neutral`;
  }
  return attendanceButtonBase;
}

export function toggleDietaryRestriction(current: string[], optionId: string, checked: boolean): string[] {
  if (checked) {
    if (optionId === "none") {
      return ["none"];
    }
    return [...current.filter((entry) => entry !== "none"), optionId];
  }
  return current.filter((entry) => entry !== optionId);
}

export function toggleTeamInterest(current: string[], teamId: string, checked: boolean): string[] {
  if (checked) {
    return [...current, teamId];
  }
  return current.filter((entry) => entry !== teamId);
}

export function parseContainerItemCount(value: string): number {
  return Number.parseInt(value, 10) || 0;
}
