import { type ApiClientError, parseError } from "./error.js";
import type {
  Application,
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

async function request<T>(url: string, apiKey: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) throw await parseError(res);
  return res.json() as Promise<T>;
}

async function post<T>(url: string, apiKey: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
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
    list: (params?: { role?: MemberRole; status?: string }): Promise<Member[]> =>
      request(buildUrl(this.baseUrl, "/members", params), this.apiKey),

    get: (id: string): Promise<Member> =>
      request(buildUrl(this.baseUrl, `/members/${encodeURIComponent(id)}`), this.apiKey),
  };

  readonly applications = {
    list: (params?: { status?: ApplicationStatus; year?: number }): Promise<Application[]> =>
      request(buildUrl(this.baseUrl, "/applications", params), this.apiKey),
  };

  readonly dues = {
    list: (params?: { userId?: string; year?: number }): Promise<DuesStatus[]> =>
      request(buildUrl(this.baseUrl, "/dues", params), this.apiKey),
  };

  readonly shifts = {
    list: (params?: { year?: number; fromDate?: string; toDate?: string; publishedOnly?: boolean }): Promise<Shift[]> =>
      request(buildUrl(this.baseUrl, "/shifts", params), this.apiKey),
  };

  readonly org = {
    get: (): Promise<OrgConfig> => request(buildUrl(this.baseUrl, "/org"), this.apiKey),
  };

  readonly payments = {
    page: (memberId: string, duesCollectionId?: string): Promise<PaymentPageResponse> =>
      post(buildUrl(this.baseUrl, "/payments/page"), this.apiKey, { memberId, duesCollectionId }),
  };
}

/** Convenience factory — equivalent to `new PlayaOSClient(opts)`. */
export function createClient(opts: ClientOptions): PlayaOSClient {
  return new PlayaOSClient(opts);
}
