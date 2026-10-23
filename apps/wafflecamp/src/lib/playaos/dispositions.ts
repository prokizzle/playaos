/**
 * ADR-103 dispositions for features with no `/api/v1` swap. Under
 * `PLAYAOS_BACKEND=playaos` a feature either links out to the camp's PlayaOS
 * portal or is hidden; on `legacy` every helper here is a no-op, so the
 * existing code path runs unchanged.
 *
 * Server actions refuse with `assertLegacyBackend()` from `./legacy-only`.
 * `legacy-db.guard.test.ts` accepts a call to any of these as a backend decision.
 */

import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";

import { getPlayaosPortalUrl } from "./env";
import { globalBackend } from "./flag";

/** Link out: under `playaos`, redirect to `portalPath` on the PlayaOS portal. */
export function redirectToPlayaosPortal(portalPath: string): void {
  if (globalBackend() === "playaos") {
    redirect(getPlayaosPortalUrl(portalPath));
  }
}

/** Hide (pages): under `playaos` the page does not exist. */
export function notFoundUnderPlayaos(): void {
  if (globalBackend() === "playaos") {
    notFound();
  }
}

/**
 * Hide (route handlers): a 404 under `playaos`, `null` on `legacy`.
 * ```ts
 * const hidden = hiddenUnderPlayaos();
 * if (hidden) return hidden;
 * ```
 */
export function hiddenUnderPlayaos(): NextResponse | null {
  return globalBackend() === "playaos" ? NextResponse.json({ error: "Not found" }, { status: 404 }) : null;
}

/** Portal origin for nav link-outs under `playaos`; `null` on `legacy` (see `./nav`). */
export function playaosPortalOrigin(): string | null {
  return globalBackend() === "playaos" ? new URL(getPlayaosPortalUrl("/")).origin : null;
}
