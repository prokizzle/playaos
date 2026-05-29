import type { ReactNode } from "react";

import type { PlayaOSClient } from "@playaos/api-client";

/**
 * Appearance overrides for PlayaOS SDK drop-in components. Stub for v1 —
 * the slot system + variable application ship in a follow-up. Accepting
 * the prop now keeps the Provider API forward-compatible: consumers can
 * start passing `appearance` config without breaking when the implementation
 * lands.
 */
export interface PlayaOSAppearance {
  /** Per-component slot class overrides. Slot map TBD. */
  elements?: Record<string, string>;
  /** CSS custom property overrides applied at the Provider boundary. */
  variables?: Record<string, string>;
}

export interface PlayaOSProviderProps {
  /**
   * Browser-safe / publishable per-camp API key. This value ships to the
   * client, so it must NOT be the server-only secret (`PLAYAOS_API_KEY`,
   * format `pk_live_*`). Pass a publishable key issued for client use — if
   * you read it from a `NEXT_PUBLIC_`-prefixed env var, that var must hold a
   * publishable key, never the server secret. For authenticated data, prefer
   * fetching server-side with `@playaos/api-client` instead.
   */
  apiKey: string;
  /**
   * Camp slug — used to derive the default base URL
   * (`https://{organization}.playaos.app`). Pass the slug your camp was
   * provisioned with.
   */
  organization: string;
  /**
   * Optional override for the resolved API base URL. Useful for staging,
   * local dev, or self-hosted PlayaOS deployments. When omitted, derives
   * from `organization`.
   */
  baseUrl?: string;
  /** Visual customization for descendant drop-in components. */
  appearance?: PlayaOSAppearance;
  /**
   * Optional OAuth client id for the org's PlayaOS auth client. Passed
   * through to descendants that initiate auth flows.
   */
  clientId?: string;
  /** Optional PlayaOS org id (UUID). Passed through to descendants. */
  orgId?: string;
  /**
   * Optional override for the auth base URL. Useful for staging, local
   * dev, or self-hosted deployments. When omitted, defaults to
   * `https://auth.playaos.app`.
   */
  authBaseUrl?: string;
  children: ReactNode;
}

export interface PlayaOSContextValue {
  /**
   * Memoized API client. Identity is stable across re-renders unless
   * `apiKey` or the resolved base URL change — descendants that capture
   * the client (e.g. for in-flight requests) won't see it swap on
   * unrelated parent re-renders.
   */
  client: PlayaOSClient;
  /** Camp slug as passed to the Provider. */
  organization: string;
  /** Browser-safe / publishable camp API key (never the server secret). Used by embed components to authenticate embed API requests. */
  apiKey: string;
  /** Resolved base URL of the PlayaOS portal (e.g. https://your-camp.playaos.app). */
  baseUrl: string;
  /** Always-present appearance object — defaults to `{}` if unset. */
  appearance: PlayaOSAppearance;
  /** OAuth client id for the org's PlayaOS auth client, if provided. */
  clientId: string | undefined;
  /** PlayaOS org id (UUID), if provided. */
  orgId: string | undefined;
  /** Resolved auth base URL — defaults to `https://auth.playaos.app`. */
  authBaseUrl: string;
}
