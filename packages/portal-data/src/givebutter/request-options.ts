const BASE_URL = "https://api.givebutter.com/v1";
const INITIAL_BACKOFF_MS = 1000;

export const GIVEBUTTER_MAX_RETRIES = 3;

export function buildGivebutterUrl(path: string): string {
  return `${BASE_URL}${path}`;
}

export function buildGivebutterHeaders(apiKey: string, init?: RequestInit): HeadersInit {
  return { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", ...init?.headers };
}

export function getRetryDelayMs(response: Response, attempt: number): number {
  const retryAfter = Number.parseInt(response.headers.get("retry-after") ?? "0", 10);
  return retryAfter > 0 ? retryAfter * 1000 : INITIAL_BACKOFF_MS * 2 ** attempt;
}
