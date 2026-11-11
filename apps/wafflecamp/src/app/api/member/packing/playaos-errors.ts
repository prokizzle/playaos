import { ApiClientError } from "@playaos/api-client";

import { apiError } from "@/lib/api/auth";
import { ValidationError } from "@/lib/errors/errors";
import { logError } from "@/lib/errors/logger";
import { apiClientErrorResponse, isEventNotFound } from "@/lib/playaos/api-client-error-response";

/**
 * Maps a PlayaOS packing failure onto the mobile API's error responses. Event-scope failures keep
 * their status, `code` and `details` (playa-0i3qp.11.4.7), so the app can tell a 409
 * `EVENT_REQUIRED` (pick one of `details.candidates`), a 403 `EVENT_READ_ONLY` and a stale event
 * apart from a missing item.
 */
export function playaosPackingError(error: unknown, fallback: string) {
  if (error instanceof ValidationError) return apiError(error.message, 400);
  if (error instanceof SyntaxError) return apiError("Invalid JSON body", 400);
  if (error instanceof ApiClientError && (error.status === 401 || error.status === 403 || error.status === 409)) {
    return apiClientErrorResponse(error);
  }
  if (error instanceof ApiClientError && isEventNotFound(error)) return apiClientErrorResponse(error);
  if (error instanceof ApiClientError && error.status === 404) return apiError("Packing item not found", 404);
  if (error instanceof ApiClientError && error.status === 400) return apiError(error.message, 400);
  logError(error, { action: "member/packing", extra: { backend: "playaos" } });
  return apiError(fallback, 500);
}
