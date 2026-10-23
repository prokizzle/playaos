// Calendar year for the current packing list. Matches the convention used by
// `src/app/(portal)/member/packing/actions.ts` and `pack-organizer/actions.ts`.
export function getDefaultCampYear(): number {
  return new Date().getFullYear();
}
