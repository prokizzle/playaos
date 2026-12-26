// The outcome of a read that depends on configuration and on the PlayaOS API. Pages render each
// case differently: "unavailable" is never shown as empty data.
import { ApiClientError } from "@playaos/api-client";

export type Loaded<T> =
  | { status: "ok"; data: T }
  | { status: "unconfigured"; missing: string[] }
  | { status: "unavailable"; message: string };

/** A short, user-safe description of a failed API call. Details go to the server log. */
export function describeFailure(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 401 || error.status === 403) return "PlayaOS refused this site's credentials.";
    if (error.status === 404) return "PlayaOS could not find this camp.";
    if (error.status === 429) return "PlayaOS is rate limiting this site. Try again shortly.";
    return `PlayaOS answered ${error.status}. Try again shortly.`;
  }
  return "PlayaOS could not be reached. Try again shortly.";
}

export function unavailable(error: unknown, operation: string): { status: "unavailable"; message: string } {
  console.error(`[camp-site] ${operation} failed`, error);
  return { status: "unavailable", message: describeFailure(error) };
}
