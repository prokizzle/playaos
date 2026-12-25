import { ApiClientError } from "@playaos/api-client";

import { apiError } from "@/lib/api/auth";
import { ActionError } from "@/lib/errors/errors";

export function photoApiError(error: unknown) {
  if (error instanceof ApiClientError) return apiError(error.message, error.status, error);
  if (error instanceof ActionError) {
    if (error.code === "VALIDATION") return apiError(error.message, 400);
    if (error.code === "FORBIDDEN") return apiError(error.message, 403);
    if (error.code === "NOT_FOUND") return apiError(error.message, 404);
    if (error.code === "CONFLICT") return apiError(error.message, 409);
  }
  return null;
}
