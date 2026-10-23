// lib/playaos/oauth-client.ts
// Resolves the ACTIVE PlayaOS OAuth client id + mode from NEXT_PUBLIC_* env
// vars. NO secret reads here — safe to import from client components. The
// confidential secret lives in oauth-client.server.ts.
//
// authorize (<PlayaOSLogin>) → exchange (/api/auth/session) → refresh
// (lib/playaos/session.ts) must all use the SAME client. This module is the
// single source of truth for which client that is.

export type ClientMode = "public" | "confidential";

// Keep existing confidential-client selection. Current tokens come from the
// auth-host OAuth facade; credentials must match the registered client.
export function getClientMode(): ClientMode {
  return process.env.NEXT_PUBLIC_PLAYAOS_CLIENT_MODE === "public"
    ? "public"
    : "confidential";
}

export function getActiveClientId(): string | undefined {
  const typed =
    getClientMode() === "confidential"
      ? process.env.NEXT_PUBLIC_PLAYAOS_CONFIDENTIAL_CLIENT_ID
      : process.env.NEXT_PUBLIC_PLAYAOS_PUBLIC_CLIENT_ID;
  // Legacy fallback during migration: the old single-client var.
  return typed || process.env.NEXT_PUBLIC_PLAYAOS_CLIENT_ID || undefined;
}
