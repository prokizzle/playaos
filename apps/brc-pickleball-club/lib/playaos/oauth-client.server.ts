// lib/playaos/oauth-client.server.ts
// Server-only resolver for the active client's credentials (includes the
// confidential secret). Not using the `server-only` package: refreshSession is
// bundled into edge middleware, so we guard against client bundling at runtime
// (top-level window check) and rely on the .server.ts suffix for intent.
import { getActiveClientId, getClientMode, type ClientMode } from "./oauth-client";

if (typeof window !== "undefined") {
  throw new Error("oauth-client.server.ts must not be imported into client code");
}

export type ActiveClientCredentials = {
  mode: ClientMode;
  clientId: string | undefined;
  // Present only in confidential mode. Never send a secret to a public client —
  // the IdP rejects that with `unexpected_secret` (HTTP 401).
  clientSecret: string | undefined;
};

export function getActiveClientCredentials(): ActiveClientCredentials {
  const mode = getClientMode();
  return {
    mode,
    clientId: getActiveClientId(),
    clientSecret:
      mode === "confidential"
        ? process.env.PLAYAOS_CONFIDENTIAL_CLIENT_SECRET ||
          process.env.PLAYAOS_CLIENT_SECRET || // legacy fallback
          undefined
        : undefined,
  };
}
