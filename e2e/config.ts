/**
 * Shared E2E config — single source of truth for hosts, URLs, and the
 * test org slug. Imported by playwright.config.ts, the Supabase auth setup,
 * and the seed script so defaults stay in sync.
 */

export const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.local";
export const E2E_ORG_SLUG = process.env.E2E_ORG_SLUG ?? "e2e-test-camp";

export const PLATFORM_BASE_URL = process.env.PLAYWRIGHT_PLATFORM_BASE_URL ?? "http://localhost:3000";
export const PORTAL_BASE_URL = `https://${E2E_ORG_SLUG}.${BASE_DOMAIN}`;
export const MARKETING_BASE_URL = `https://${BASE_DOMAIN}`;
export const PLATFORM_HOST_BASE_URL = `https://app.${BASE_DOMAIN}`;

/** Regex-escaped BASE_DOMAIN for safe use inside `new RegExp(...)`. */
export const BASE_DOMAIN_REGEX = BASE_DOMAIN.replace(/\./g, "\\.");
