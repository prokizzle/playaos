import { ApiClientError } from "@playaos/api-client";

import { ActionError } from "@/lib/errors/errors";
export async function financeRequest<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof ApiClientError) {
      const code =
        error.status === 409
          ? "CONFLICT"
          : error.status === 404
            ? "NOT_FOUND"
            : error.status === 403
              ? "FORBIDDEN"
              : error.status === 400
                ? "VALIDATION"
                : null;
      if (code) throw new ActionError(error.message, code);
    }
    throw error;
  }
}
