import { type ApiClientError, parseError } from "./error.js";
import type {
  Application,
  ApplicationCreatePayload,
  ApplicationCreateResponse,
  ApplicationStatus,
  DuesStatus,
  Member,
  MemberRole,
  OrgConfig,
  PaymentPageResponse,
  Shift,
} from "./types.js";

export type { ApiClientError };

interface ClientOptions {
  /** Base URL of the PlayaOS portal, e.g. https://your-camp.playaos.app */
  baseUrl: string;
  /** API key in the format pk_live_* */
  apiKey: string;
}

function buildUrl(base: string, path: string, params?: Record<string, string | number | boolean | undefined>): string {
  const url = new URL(`${base}/api/v1${path}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      // Skip undefined and false booleans — z.coerce.boolean() on the server uses Boolean(),
      // which treats any non-empty string (including "false") as true. Omitting a false boolean
      // param has the same effect as the server default (unfiltered).
      if (v !== undefined && v !== false) url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

function buildEmbedUrl(base: string, path: string): string {
  return `${base}/api/embed/v1${path}`;
}

async function request<T>(url: string, apiKey: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal,
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

async function post<T>(url: string, apiKey: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

async function postEmbed<T>(
  url: string,
  campKey: string,
  body: unknown,
  opts?: { accessToken?: string; signal?: AbortSignal },
): Promise<T> {
  const headers: Record<string, string> = {
    "X-Camp-Key": campKey,
    "Content-Type": "application/json",
  };
  if (opts?.accessToken) headers.Authorization = `Bearer ${opts.accessToken}`;
  const res = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: opts?.signal,
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

export class PlayaOSClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(opts: ClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/$/, "");
    this.apiKey = opts.apiKey;
  }

  readonly members = {
    list: (params?: { role?: MemberRole; status?: string }, opts?: { signal?: AbortSignal }): Promise<Member[]> =>
      request(buildUrl(this.baseUrl, "/members", params), this.apiKey, opts?.signal),

    get: (id: string, opts?: { signal?: AbortSignal }): Promise<Member> =>
      request(buildUrl(this.baseUrl, `/members/${encodeURIComponent(id)}`), this.apiKey, opts?.signal),
  };

  readonly applications = {
    list: (
      params?: { status?: ApplicationStatus; year?: number },
      opts?: { signal?: AbortSignal },
    ): Promise<Application[]> => request(buildUrl(this.baseUrl, "/applications", params), this.apiKey, opts?.signal),

    // Anonymous external-camp submission against POST /api/embed/v1/applications
    // (PLA-481). Uses the X-Camp-Key header rather than Bearer auth. Pass
    // `accessToken` to additionally send a PlayaOS IdP JWT (PLA-573 path) so
    // the server trusts the verified profile claim and skips the email-based
    // bootstrap.
    create: (
      payload: ApplicationCreatePayload,
      opts?: { accessToken?: string; signal?: AbortSignal },
    ): Promise<ApplicationCreateResponse> =>
      postEmbed(buildEmbedUrl(this.baseUrl, "/applications"), this.apiKey, payload, opts),
  };

  readonly dues = {
    list: (params?: { userId?: string; year?: number }, opts?: { signal?: AbortSignal }): Promise<DuesStatus[]> =>
      request(buildUrl(this.baseUrl, "/dues", params), this.apiKey, opts?.signal),
  };

  readonly shifts = {
    list: (
      params?: { year?: number; fromDate?: string; toDate?: string; publishedOnly?: boolean },
      opts?: { signal?: AbortSignal },
    ): Promise<Shift[]> => request(buildUrl(this.baseUrl, "/shifts", params), this.apiKey, opts?.signal),
  };

  readonly org = {
    get: (opts?: { signal?: AbortSignal }): Promise<OrgConfig> =>
      request(buildUrl(this.baseUrl, "/org"), this.apiKey, opts?.signal),
  };

  readonly payments = {
    page: (
      memberId: string,
      duesCollectionId?: string,
      opts?: { signal?: AbortSignal },
    ): Promise<PaymentPageResponse> =>
      post(buildUrl(this.baseUrl, "/payments/page"), this.apiKey, { memberId, duesCollectionId }, opts?.signal),
  };
}

/** Convenience factory — equivalent to `new PlayaOSClient(opts)`. */
export function createClient(opts: ClientOptions): PlayaOSClient {
  return new PlayaOSClient(opts);
}
