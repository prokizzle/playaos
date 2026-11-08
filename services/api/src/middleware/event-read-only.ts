import { EventReadOnlyError } from "@playa-os/portal-infra/errors";

/** The domain's read-only code (ADR-132), stable across module copies, unlike `instanceof`. */
const EVENT_READ_ONLY = "EVENT_READ_ONLY";

interface EventReadOnlyLogInput {
  requestId: string | undefined;
  method: string;
  path: string;
  orgId?: string;
  keyId?: string;
}

/**
 * A write the domain refused because its event is archived (playa-0i3qp.11.2.33). Matched by
 * class and by code: a second copy of `@playa-os/portal-infra` (a transpiled workspace package)
 * makes `instanceof` false, but the code survives. Only this error, never ForbiddenError at large.
 */
export function isEventReadOnlyError(err: unknown): boolean {
  if (err instanceof EventReadOnlyError) return true;
  return err instanceof Error && (err as { code?: unknown }).code === EVENT_READ_ONLY;
}

export function buildEventReadOnlyLog(input: EventReadOnlyLogInput) {
  return {
    level: "warn",
    event: "event_read_only",
    timestamp: new Date().toISOString(),
    method: input.method,
    path: input.path,
    requestId: input.requestId,
    orgId: input.orgId,
    keyId: input.keyId,
  };
}
