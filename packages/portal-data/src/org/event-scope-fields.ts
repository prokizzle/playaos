import { z } from "zod";

/** Camp years a contract may name. Matches the existing `/api/v1` year bounds. */
export const MIN_EVENT_SCOPE_YEAR = 2000;
export const MAX_EVENT_SCOPE_YEAR = 2100;

/**
 * Optional ADR-132 scope fields for a write body validated in `portal-data`. The caller resolves
 * them (`resolveEventScope`) before the operation runs. Dependency-free so schema modules can use it.
 */
export const eventScopeFields = {
  year: z.number().int().min(MIN_EVENT_SCOPE_YEAR).max(MAX_EVENT_SCOPE_YEAR).optional(),
  eventId: z.string().uuid().optional(),
};
