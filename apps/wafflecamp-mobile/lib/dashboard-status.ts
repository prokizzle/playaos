import type { DashboardResponse } from '@/types/member';

/** Persisted legacy Sets may hydrate as plain objects; refresh before trusting their status. */
export function isDashboardSectionUnavailable(
  data: DashboardResponse | undefined,
  error: unknown,
  section: string,
): boolean {
  return (
    !data || !!error || !(data.failedSections instanceof Set) || data.failedSections.has(section)
  );
}
