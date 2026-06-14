import { redirect } from "next/navigation";

import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { logError } from "@playa-os/portal-infra/errors/logger";

export function redirectMissingProfileToNoAccess(error: unknown): void {
  if (error instanceof AuthError && error.message === AuthError.PROFILE_NOT_FOUND) {
    logError(error, { action: "redirectMissingProfileToNoAccess", extra: { redirectTo: "/no-access" } });
    redirect("/no-access");
  }
}
