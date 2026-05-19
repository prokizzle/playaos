"use client";

import { AuthenticateWithRedirectCallback } from "@clerk/nextjs";

/**
 * Legacy SSO callback surface — rendered when `NEXT_PUBLIC_AUTH_APP_ENABLED`
 * is unset / false. Once Phase 2 finishes rollout and Phase 3 cleanup runs,
 * this component gets deleted along with the rest of the in-repo auth UI.
 */
export function LegacySsoCallback() {
  return <AuthenticateWithRedirectCallback />;
}
