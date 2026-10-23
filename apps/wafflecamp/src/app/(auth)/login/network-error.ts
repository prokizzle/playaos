import { logError } from "@/lib/errors/logger";

export const TRANSIENT_NETWORK_ERROR_MESSAGE = "Network error. Please check your connection and try again.";

const TRANSIENT_NETWORK_ERROR_PATTERN =
  /failed to fetch|load failed|network error|networkerror|network request failed/i;

export function isTransientNetworkError(err: unknown): boolean {
  return err instanceof TypeError && TRANSIENT_NETWORK_ERROR_PATTERN.test(err.message);
}

export function reportTransientNetworkError(err: unknown, action: string): boolean {
  if (!isTransientNetworkError(err)) return false;

  logError(err, { action }, { captureSentry: false });
  return true;
}
