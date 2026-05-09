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
   * Per-camp API key (format `pk_live_*`). Read from your environment
   * (e.g. `process.env.NEXT_PUBLIC_PLAYAOS_API_KEY`). Each camp issues
   * its own key from the PlayaOS portal.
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
  /** Camp API key (pk_live_* / pk_test_*). Used by embed components to authenticate embed API requests. */
  apiKey: string;
  /** Resolved base URL of the PlayaOS portal (e.g. https://your-camp.playaos.app). */
  baseUrl: string;
  /** Always-present appearance object — defaults to `{}` if unset. */
  appearance: PlayaOSAppearance;
}
