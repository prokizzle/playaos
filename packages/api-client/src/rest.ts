/**
 * Lightweight fetch-based REST client for mobile / third-party consumers.
 *
 * Mirrors the REST API v1 surface exposed by the Hono app at `/api/v1`.
 */

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

async function parseApiError(res: Response): Promise<ApiClientError> {
  try {
    const body = (await res.json()) as { message?: string; code?: string };
    return new ApiClientError(res.status, body.code ?? "UNKNOWN", body.message ?? res.statusText);
  } catch {
    return new ApiClientError(res.status, "UNKNOWN", res.statusText);
  }
}

export function createRestClient(opts: { baseUrl: string; token?: string; orgHost?: string }) {
  const buildHeaders = (): Record<string, string> => {
    const h: Record<string, string> = { "Content-Type": "application/json" };
    if (opts.token) h.Authorization = `Bearer ${opts.token}`;
    if (opts.orgHost) h["x-org-host"] = opts.orgHost;
    return h;
  };

  return {
    /** Update the auth token (e.g. after refresh). */
    setToken(token: string) {
      opts.token = token;
    },

    async get<T>(path: string): Promise<T> {
      const res = await fetch(`${opts.baseUrl}/api/v1${path}`, { headers: buildHeaders() });
      if (!res.ok) throw await parseApiError(res);
      return res.json() as Promise<T>;
    },

    async post<T>(path: string, body?: unknown): Promise<T> {
      const res = await fetch(`${opts.baseUrl}/api/v1${path}`, {
        method: "POST",
        headers: buildHeaders(),
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw await parseApiError(res);
      return res.json() as Promise<T>;
    },

    async put<T>(path: string, body?: unknown): Promise<T> {
      const res = await fetch(`${opts.baseUrl}/api/v1${path}`, {
        method: "PUT",
        headers: buildHeaders(),
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw await parseApiError(res);
      return res.json() as Promise<T>;
    },

    async patch<T>(path: string, body?: unknown): Promise<T> {
      const res = await fetch(`${opts.baseUrl}/api/v1${path}`, {
        method: "PATCH",
        headers: buildHeaders(),
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw await parseApiError(res);
      return res.json() as Promise<T>;
    },

    async delete<T>(path: string): Promise<T> {
      const res = await fetch(`${opts.baseUrl}/api/v1${path}`, {
        method: "DELETE",
        headers: buildHeaders(),
      });
      if (!res.ok) throw await parseApiError(res);
      return res.json() as Promise<T>;
    },
  };
}

export type RestClient = ReturnType<typeof createRestClient>;
