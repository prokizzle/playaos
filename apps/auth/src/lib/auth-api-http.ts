import type { NextRequest } from "next/server";

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

/** Match portal reserved slugs in src/lib/org-context.ts (plus auth — not a camp origin). */
const RESERVED_CAMP_SUBDOMAINS = new Set(["app", "www", "api", "auth", "studio", "status", "docs", "help", "admin"]);

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
} as const;

/** Camp portal origins allowed to call auth.playaos.app token APIs from the browser. */
export function isAllowedCampCorsOrigin(origin: string | null): boolean {
  if (!origin) return false;
  try {
    const { protocol, hostname } = new URL(origin);
    if (hostname === BASE_DOMAIN || hostname === `www.${BASE_DOMAIN}`) {
      return protocol === "https:";
    }
    if (hostname.endsWith(`.${BASE_DOMAIN}`)) {
      if (protocol !== "https:") return false;
      const sub = hostname.slice(0, -(BASE_DOMAIN.length + 1));
      if (!sub || sub.includes(".")) return false;
      return !RESERVED_CAMP_SUBDOMAINS.has(sub);
    }
    if (protocol === "http:" && (hostname === "localhost" || hostname === "127.0.0.1")) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function authApiCorsHeaders(
  request: NextRequest,
  options: { methods: string; allowHeaders: string },
): Record<string, string> {
  const headers: Record<string, string> = {
    ...NO_STORE_HEADERS,
    "Access-Control-Allow-Methods": options.methods,
    "Access-Control-Allow-Headers": options.allowHeaders,
    Vary: "Origin",
  };
  const origin = request.headers.get("origin");
  if (origin && isAllowedCampCorsOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

export function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "unknown";
}

export async function readJsonBody(request: NextRequest): Promise<{ ok: true; value: unknown } | { ok: false }> {
  try {
    return { ok: true, value: await request.json() };
  } catch {
    return { ok: false };
  }
}

export function oauthJsonResponse(body: unknown, status: number, headers: Record<string, string>): Response {
  return Response.json(body, { status, headers });
}
