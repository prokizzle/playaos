import type { Result } from "@playa-os/portal-infra/errors/result";

/** Shown when the action itself throws (network or server failure) instead of returning a Result. */
export const MENU_ACTION_FALLBACK_ERROR = "Something went wrong. Please try again.";

/**
 * Runs a menu Server Action and returns its error message, or null when it succeeded
 * (playa-0i3qp.11.20). The actions return a `Result` instead of throwing, so a refused write such
 * as EVENT_READ_ONLY or FORBIDDEN must be read from it: ignoring it closed the form as if it saved.
 */
export async function runMenuAction(action: () => Promise<Result<unknown>>): Promise<string | null> {
  try {
    const result = await action();
    return result.success ? null : result.error || MENU_ACTION_FALLBACK_ERROR;
  } catch {
    return MENU_ACTION_FALLBACK_ERROR;
  }
}
