/**
 * Shared E2E config — single source of truth for hosts, URLs, and the
 * test org slug. Imported by playwright.config.ts, the Supabase auth setup,
 * and the seed script so defaults stay in sync.
 *
 * Local/CI (no Caddy): set PLAYWRIGHT_LOCAL_APPS=1 so hosts use HTTP + ports and
 * Chromium maps *.playaos.local → 127.0.0.1 (see playwright.config.ts).
 */

export const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.local";
export const E2E_ORG_SLUG = process.env.E2E_ORG_SLUG ?? "e2e-test-camp";

/** When set, use http://{host}:{port} URLs instead of https:// (Caddy) URLs. */
export const LOCAL_APPS = process.env.PLAYWRIGHT_LOCAL_APPS === "1" || process.env.CI === "true";

const localHttp = (host: string, port: number): string => `http://${host}:${port}`;

export const PLATFORM_BASE_URL =
  process.env.PLAYWRIGHT_PLATFORM_BASE_URL ??
  (LOCAL_APPS ? localHttp(`app.${BASE_DOMAIN}`, 3100) : `https://app.${BASE_DOMAIN}`);

export const PORTAL_BASE_URL =
  process.env.PLAYWRIGHT_PORTAL_BASE_URL ??
  (LOCAL_APPS ? localHttp(`${E2E_ORG_SLUG}.${BASE_DOMAIN}`, 3001) : `https://${E2E_ORG_SLUG}.${BASE_DOMAIN}`);

export const AUTH_BASE_URL =
  process.env.PLAYWRIGHT_AUTH_BASE_URL ??
  (LOCAL_APPS ? localHttp(`auth.${BASE_DOMAIN}`, 3002) : `https://auth.${BASE_DOMAIN}`);

export const MARKETING_BASE_URL =
  process.env.PLAYWRIGHT_MARKETING_BASE_URL ?? (LOCAL_APPS ? "http://localhost:3000" : `https://${BASE_DOMAIN}`);

export const PLATFORM_HOST_BASE_URL =
  process.env.PLAYWRIGHT_PLATFORM_HOST_BASE_URL ??
  (LOCAL_APPS ? localHttp(`app.${BASE_DOMAIN}`, 3100) : `https://app.${BASE_DOMAIN}`);

/** Regex-escaped BASE_DOMAIN for safe use inside `new RegExp(...)`. */
export const BASE_DOMAIN_REGEX = BASE_DOMAIN.replace(/\./g, "\\.");
