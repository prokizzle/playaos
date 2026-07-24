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
