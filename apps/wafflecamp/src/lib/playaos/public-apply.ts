import { logWarning } from "@/lib/errors/logger";

import { globalBackend } from "./flag";

export const PUBLIC_APPLY_UNAVAILABLE_MESSAGE =
  "Applications are temporarily unavailable while we move to our new system. Please check back soon.";

/**
 * The public apply flow (`/apply`, `/apply/status`) has no PlayaOS equivalent
 * yet, so under `PLAYAOS_BACKEND=playaos` it refuses outright instead of
 * reading or writing the legacy database (ADR-095, cutover decision D7).
 *
 * The SDK's `applications.create` (POST /api/embed/v1/applications) covers only
 * the final submit. It needs a camp key, has no draft save/resume or applicant
 * status read, and the waffles magic-link sign-in creates the applicant in the
 * legacy auth project (decision D8). Wiring the submit alone would leave the
 * rest of the flow on legacy.
 */
export class PublicApplyUnavailableError extends Error {
  readonly code = "applications_unavailable" as const;

  constructor(readonly action: string) {
    super(PUBLIC_APPLY_UNAVAILABLE_MESSAGE);
    this.name = "PublicApplyUnavailableError";
  }
}

/**
 * Returns the typed error (and logs it) when the public apply flow is unavailable
 * on the active backend, or `null` under `legacy`, meaning proceed unchanged.
 */
export function publicApplyUnavailable(action: string): PublicApplyUnavailableError | null {
  // The global flag, like every other cutover gate: a per-domain override must
  // not let apply write legacy rows while email and push are globally off.
  const backend = globalBackend();
  if (backend !== "playaos") {
    return null;
  }
  logWarning("Public apply refused: no PlayaOS endpoint yet", {
    action,
    extra: { event: "public_apply_unavailable", reason: "backend=playaos", backend },
  });
  return new PublicApplyUnavailableError(action);
}
