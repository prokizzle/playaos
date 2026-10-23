// lib/playaos/client.ts
// SERVER-ONLY. Holds the pk_live_* camp key. Must NEVER be imported by a
// client component — `server-only` enforces this at build time. The client
// is constructed lazily on first use so a missing env var fails the call
// site that depends on PlayaOS, NOT the unrelated importers (e.g. the
// interest form's submitInterest action, which uses PlayaOS as one of
// four parallel pipes and is designed to survive a single pipe failing).

import "server-only";
import * as Sentry from "@sentry/nextjs";
import { createClient, type PlayaOSClient } from "@playaos/api-client";

let cached: PlayaOSClient | null = null;

// @playaos/api-client doesn't expose its package.json in its package "exports",
// so we can't read it dynamically. Keep this in sync with package.json on
// every SDK bump — bumping the dep without bumping this string just means
// Sentry tags will lag behind reality, not a runtime error.
const PLAYAOS_SDK_VERSION = "0.12.0";

function build(): PlayaOSClient {
  const apiKey = process.env.PLAYAOS_API_KEY;
  const baseUrl = process.env.PLAYAOS_API_BASE_URL;
  if (!apiKey) throw new Error("PLAYAOS_API_KEY env not set");
  if (!baseUrl) throw new Error("PLAYAOS_API_BASE_URL env not set");
  // Surface base URL + SDK version on EVERY subsequent Sentry event from this
  // worker. Sentry.setTag binds to the current request's isolation scope —
  // only the first request through `build()` would get tagged. The global
  // scope's tags fork into every child scope, so this is what we actually
  // want for a "this worker is configured with X" constant.
  const globalScope = Sentry.getGlobalScope();
  globalScope.setTag("playaos_api_base", baseUrl);
  globalScope.setTag("playaos_sdk_version", PLAYAOS_SDK_VERSION);
  return createClient({ apiKey, baseUrl });
}

// Lazy accessor — env-missing throws only when something actually calls
// playaos.*, not at module import.
export const playaos: PlayaOSClient = new Proxy({} as PlayaOSClient, {
  get(_target, prop) {
    if (!cached) cached = build();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const value = (cached as any)[prop];
    return typeof value === "function" ? value.bind(cached) : value;
  },
});
