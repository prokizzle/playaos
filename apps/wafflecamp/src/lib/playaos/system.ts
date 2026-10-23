import { createClient, type PlayaOSClient } from "@playaos/api-client";

import { getPlayaosApiKey, getPlayaosApiUrl } from "./env";

/**
 * Org-key-only PlayaOS client for **cron and webhook routes only** — there is
 * no member context there, so member-scoped endpoints stay unreachable by
 * design.
 *
 * Do NOT import this from server actions, pages or components. The
 * `system.import-guard.test.ts` test enforces it, and per ADR-085 request code
 * must go through `getPlayaos()` with a member token.
 */
export function getSystemClient(): PlayaOSClient {
  return createClient({ baseUrl: getPlayaosApiUrl(), apiKey: getPlayaosApiKey() });
}
