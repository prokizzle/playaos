import { AuthError, ForbiddenError } from "./errors";

/**
 * Run an admin **read** used from RSC. Auth denials (`ForbiddenError` /
 * `AuthError`) return `fallback` instead of surfacing as a Next.js 500.
 * All other errors rethrow. Mutations should keep throwing / use
 * `withErrorHandling` — do not wrap them with this helper (PLA-1084 / ADR-077 Phase 4).
 */
export async function adminReadOrFallback<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof AuthError) {
      return fallback;
    }
    throw err;
  }
}
