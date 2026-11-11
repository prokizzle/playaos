import "server-only";

import { SettingsError } from "@playa-os/portal-data/settings/admin";
import { ActionError, ConflictError } from "@playa-os/portal-infra/errors/errors";

export type { CampYearEventOutcome } from "./camp-year-event-notice";

/**
 * Run a camp-year lifecycle call from a portal Server Action. The lifecycle module
 * (`@playa-os/portal-data/settings/camp-year-lifecycle`) is the only camp_years writer; its refusals
 * are SettingsErrors, which `withErrorHandling` would hide behind a generic message, so they become
 * the matching ActionError and the admin sees the lifecycle's own reason.
 */
export async function runCampYearLifecycle<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof SettingsError)) throw error;
    if (error.code === "not_found") throw new ActionError(error.message, "NOT_FOUND");
    throw new ConflictError(error.message);
  }
}
