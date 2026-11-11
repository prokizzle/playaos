import { EMBED_API_BASE } from "./config";

/**
 * Fields accepted by the embed applications endpoint. Only `first_name`, `last_name`,
 * and `email` are required; the rest are optional. These are a subset of the permissive
 * `applicationSchema` in `@playaos/api-client` (snake_case, no key remapping needed).
 */
export interface ApplicationInput {
  first_name: string;
  last_name: string;
  email: string;
  phone?: string;
  hometown?: string;
  about_yourself?: string;
  referral_code?: string;
  /** The event applied to; required when the camp has several events in its configured year. */
  event_id?: string;
  /**
   * Unpredictable per-form UUID, reused when the same form retries (playa-0i3qp.11.76). The server
   * replays an accepted submit only for this key, so a double-click or network retry never creates
   * a second applicant.
   */
  submission_id?: string;
}

export interface ApplicationResult {
  applicationId: string;
  status: string;
}

export class EmbedApplyError extends Error {
  constructor(public readonly status: number) {
    super(`application submit failed: ${status}`);
    this.name = "EmbedApplyError";
  }
}

/**
 * Submit an application to a camp anonymously — the camp key alone authorizes the
 * request, so no member sign-in (unlike the dues/directory helpers). Throws
 * {@link EmbedApplyError} carrying the HTTP status on a non-2xx response (e.g. 409
 * duplicate, 400 validation) so callers can branch on it.
 */
export async function submitApplication(campKey: string, input: ApplicationInput): Promise<ApplicationResult> {
  // camp_key as a query param (in addition to the X-Camp-Key header) so the CORS preflight
  // can resolve the key's origin allowlist — custom headers are absent on the OPTIONS preflight.
  const res = await fetch(`${EMBED_API_BASE}/applications?camp_key=${encodeURIComponent(campKey)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Camp-Key": campKey },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw new EmbedApplyError(res.status);
  return (await res.json()) as ApplicationResult;
}
