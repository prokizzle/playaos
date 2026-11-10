import type { Failure } from "@playa-os/portal-infra/errors/result";

/** Failures the menu actions return through `withErrorHandling` (playa-0i3qp.11.20). */
export const READ_ONLY: Failure = {
  success: false,
  error: "This event is archived and read-only",
  code: "EVENT_READ_ONLY",
};
export const FORBIDDEN: Failure = {
  success: false,
  error: "You don't have permission to do that",
  code: "FORBIDDEN",
};
