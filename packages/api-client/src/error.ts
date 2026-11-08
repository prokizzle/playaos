export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    /**
     * Seconds to wait before retrying, parsed from a numeric `Retry-After`
     * response header when the server sends one (commonly on 429 and 503).
     * Undefined when the header is absent or in HTTP-date form.
     */
    public readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

/**
 * Error codes a caller may branch on. `ApiClientError.code` stays a plain `string`, since the API
 * can add codes; compare against these constants rather than string literals.
 */
export const ApiErrorCode = {
  /** 403: the request writes to an archived event, which is read-only (ADR-128/132). */
  EVENT_READ_ONLY: "EVENT_READ_ONLY",
  /** 409: a year-only request matches more than one event; resend with `eventId` (ADR-132). */
  EVENT_REQUIRED: "EVENT_REQUIRED",
} as const;

/** The embed API spells the read-only code in lower_snake; methods that fall back to embed see it. */
const EMBED_EVENT_READ_ONLY = "event_read_only";

/** An `ApiClientError` that `isEventReadOnlyError` accepted: a 403 with either read-only spelling. */
export type EventReadOnlyApiError = ApiClientError & {
  readonly status: 403;
  readonly code: typeof ApiErrorCode.EVENT_READ_ONLY | typeof EMBED_EVENT_READ_ONLY;
};

/**
 * True when a write was refused because its event is archived and read-only: 403 with code
 * `EVENT_READ_ONLY` (or embed's `event_read_only`). Reads of an archived event still succeed. Plain
 * 403 FORBIDDEN (scope or role) is not this error.
 */
export function isEventReadOnlyError(error: unknown): error is EventReadOnlyApiError {
  return (
    error instanceof ApiClientError &&
    error.status === 403 &&
    (error.code === ApiErrorCode.EVENT_READ_ONLY || error.code === EMBED_EVENT_READ_ONLY)
  );
}

/**
 * Parse the `Retry-After` header into integer seconds. Only the delta-seconds
 * form is honored; the HTTP-date form is ignored (returns undefined) since
 * callers expect a seconds hint.
 */
function parseRetryAfter(res: Response): number | undefined {
  const header = res.headers?.get?.("retry-after")?.trim();
  return header && /^\d+$/.test(header) ? parseInt(header, 10) : undefined;
}

export async function parseError(res: Response): Promise<ApiClientError> {
  const retryAfter = parseRetryAfter(res);
  try {
    const body = (await res.json()) as { error?: string; code?: string };
    return new ApiClientError(res.status, body.code ?? "UNKNOWN", body.error ?? res.statusText, retryAfter);
  } catch {
    return new ApiClientError(res.status, "UNKNOWN", res.statusText, retryAfter);
  }
}
