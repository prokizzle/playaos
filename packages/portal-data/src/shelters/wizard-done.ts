import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

/**
 * The best-effort `.catch` for marking the shelter wizard done after a shelter write commits. The
 * write itself is never undone. An archived event refuses the flag (`EventReadOnlyError`, ADR-132):
 * that is an expected outcome, not an error, so it is not logged.
 */
export function logWizardDoneFailure(action: string, extra: Record<string, unknown>) {
  return (error: unknown): void => {
    if (error instanceof EventReadOnlyError) return;
    logError(error, { action, extra });
  };
}
