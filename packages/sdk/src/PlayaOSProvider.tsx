"use client";

import { useMemo } from "react";

import { createClient } from "@playaos/api-client";

import { PlayaOSContext } from "./context";
import type { PlayaOSAppearance, PlayaOSProviderProps } from "./types";

// Frozen so an accidental consumer mutation can't leak across Provider
// instances or future renders — this object is shared by every Provider
// that omits `appearance`.
const EMPTY_APPEARANCE: PlayaOSAppearance = Object.freeze({});

// RFC-1035-flavored subdomain shape: lowercase letters, digits, hyphens.
// Strict on purpose — characters like `/`, `@`, `:`, or whitespace would
// otherwise interpolate into the host and route authenticated requests
// to the wrong domain.
const ORGANIZATION_SLUG = /^[a-z0-9-]+$/;

/**
 * Root SDK Provider. Wrap your app once at the root, then descendants
 * can call SDK hooks (`useDuesStatus`, `useRealtime`) and render drop-in
 * components (`<DuesPaymentWidget>`, etc).
 *
 * Same shape as Stripe's `<Elements>`, Clerk's `<ClerkProvider>`, and
 * Supabase's session provider — a single root that builds + memoizes a
 * client and exposes it to descendants via Context.
 *
 * Memoization: the api client is recreated only when `apiKey` or the
 * resolved base URL change. Descendants that capture the client for
 * in-flight requests therefore see a stable identity across unrelated
 * parent re-renders.
 */
export function PlayaOSProvider({ apiKey, organization, baseUrl, appearance, children }: PlayaOSProviderProps) {
  if (!baseUrl && !ORGANIZATION_SLUG.test(organization)) {
    throw new Error(
      `Invalid \`organization\` value: ${JSON.stringify(organization)}. Expected a camp slug — lowercase letters, digits, and hyphens only. If you need a custom host, pass \`baseUrl\` explicitly.`,
    );
  }

  const resolvedBaseUrl = baseUrl ?? `https://${organization}.playaos.app`;

  const client = useMemo(() => createClient({ apiKey, baseUrl: resolvedBaseUrl }), [apiKey, resolvedBaseUrl]);

  const value = useMemo(
    () => ({ client, organization, appearance: appearance ?? EMPTY_APPEARANCE }),
    [client, organization, appearance],
  );

  return <PlayaOSContext.Provider value={value}>{children}</PlayaOSContext.Provider>;
}
