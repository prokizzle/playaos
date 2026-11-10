"use client";

import { useMemo } from "react";

import { createClient } from "@playaos/api-client";

import { variablesToStyle } from "./appearance";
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
 * components (`<DuesStatusBadge>`, `<GivebutterPaymentWidget>`, etc).
 *
 * Same shape as Stripe's `<Elements>` or a session provider — a single
 * root that builds + memoizes a client and exposes it to descendants via
 * Context.
 *
 * Memoization: the api client is recreated only when `apiKey` or the
 * resolved base URL change. Descendants that capture the client for
 * in-flight requests therefore see a stable identity across unrelated
 * parent re-renders.
 */
export function PlayaOSProvider({
  apiKey,
  organization,
  baseUrl,
  appearance,
  clientId,
  orgId,
  authBaseUrl,
  children,
}: PlayaOSProviderProps) {
  if (!baseUrl && !ORGANIZATION_SLUG.test(organization)) {
    throw new Error(
      `Invalid \`organization\` value: ${JSON.stringify(organization)}. Expected a camp slug — lowercase letters, digits, and hyphens only. If you need a custom host, pass \`baseUrl\` explicitly.`,
    );
  }

  const resolvedBaseUrl = (baseUrl ?? `https://${organization}.playaos.app`).replace(/\/+$/, "");
  const resolvedAuthBaseUrl = (authBaseUrl ?? "https://auth.playaos.app").replace(/\/+$/, "");

  const client = useMemo(() => createClient({ apiKey, baseUrl: resolvedBaseUrl }), [apiKey, resolvedBaseUrl]);

  const value = useMemo(
    () => ({
      client,
      organization,
      apiKey,
      baseUrl: resolvedBaseUrl,
      appearance: appearance ?? EMPTY_APPEARANCE,
      clientId,
      orgId,
      authBaseUrl: resolvedAuthBaseUrl,
    }),
    [client, organization, apiKey, resolvedBaseUrl, appearance, clientId, orgId, resolvedAuthBaseUrl],
  );

  // The Provider only emits a wrapper element when there are CSS variables
  // to host. Without variables, a wrapper would be pure DOM noise — and
  // worse, an unconditional `<div>` is invalid HTML in some contexts (a
  // consumer placing the Provider inside `<table>` / `<tbody>` / `<tr>`
  // would emit invalid markup). Rendering as a Fragment in the no-vars
  // path eliminates that bug for the common case.
  //
  // When variables ARE present we accept the wrapper trade-off: the
  // wrapper scopes CSS custom properties so multiple Providers (e.g. two
  // camps embedded in one page) don't trample each other's tokens.
  // `display: contents` keeps it layout-invisible; CSS variables still
  // cascade to descendants regardless of display. Consumers who set
  // `variables` and place the Provider inside table-content elements
  // should hoist the Provider above the table.
  const variables = appearance?.variables;
  const hasVariables = variables !== undefined && Object.keys(variables).length > 0;
  const wrapperStyle = useMemo(
    () => (hasVariables && variables ? variablesToStyle(variables) : undefined),
    [hasVariables, variables],
  );

  return (
    <PlayaOSContext.Provider value={value}>
      {wrapperStyle ? <div style={wrapperStyle}>{children}</div> : children}
    </PlayaOSContext.Provider>
  );
}
