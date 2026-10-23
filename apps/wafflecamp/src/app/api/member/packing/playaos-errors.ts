import { ApiClientError } from "@playaos/api-client";

import { apiError } from "@/lib/api/auth";
import { ValidationError } from "@/lib/errors/errors";
import { logError } from "@/lib/errors/logger";

/** Maps a PlayaOS packing failure onto the mobile API's error responses. */
export function playaosPackingError(error: unknown, fallback: string) {
  if (error instanceof ValidationError) return apiError(error.message, 400);
  if (error instanceof SyntaxError) return apiError("Invalid JSON body", 400);
  if (error instanceof ApiClientError && (error.status === 401 || error.status === 403)) {
    return apiError(error.message, error.status);
  }
  if (error instanceof ApiClientError && error.status === 404) return apiError("Packing item not found", 404);
  if (error instanceof ApiClientError && error.status === 400) return apiError(error.message, 400);
  logError(error, { action: "member/packing", extra: { backend: "playaos" } });
  return apiError(fallback, 500);
}
