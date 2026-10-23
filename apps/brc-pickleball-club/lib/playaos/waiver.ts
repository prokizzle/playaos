// lib/playaos/waiver.ts
// Server-only helpers for the member waiver surface (/member/waivers).
// PlayaOS exposes a single active waiver per org/year (waivers.active) plus a
// per-member signed-status check (waivers.status, anchored by the member's
// Bearer idToken). Signing additionally needs the member's applicationId, which
// the session doesn't carry — we resolve it from the applications list by
// matching userId.

import "server-only";
import * as Sentry from "@sentry/nextjs";
import { playaos } from "./client";
import { findInPages } from "./pagination";
import type { Waiver, WaiverStatus } from "@playaos/api-client";

// The active waiver for the org. Returns null when no active waiver exists or the
// endpoint is unreachable — callers show a friendly empty state rather than an error.
export async function getActiveWaiver(orgId: string): Promise<Waiver | null> {
  try {
    return await playaos.waivers.active(orgId);
  } catch (err) {
    Sentry.addBreadcrumb({
      message: "No active waiver — showing empty waiver state",
      category: "playaos.waiver",
      level: "info",
    });
    return null;
  }
}

// This member's signed status for the active waiver. Best-effort: on failure
// return null so the page can fall back to treating the waiver as unsigned
// rather than erroring out.
export async function getMyWaiverStatus(
  orgId: string,
  idToken: string,
): Promise<WaiverStatus | null> {
  try {
    return await playaos.waivers.status(orgId, { accessToken: idToken });
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "waiver-status" },
    });
    return null;
  }
}

// Resolve the member's applicationId (required by the sign payload) by matching
// the application list on userId. Best-effort → null; the sign action treats a
// null as a hard "can't sign" error so we never POST an empty applicationId.
export async function resolveApplicationId(userId: string): Promise<string | null> {
  try {
    const app = await findInPages(
      (cursor) => playaos.applications.list({ cursor }),
      (application) => application.userId === userId,
    );
    return app?.id ?? null;
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "waiver-resolve-application" },
    });
    return null;
  }
}

// A waiver needs signing when the member has never signed, or signed an older
// version (admin republished → re-sign required).
export function needsSigning(
  waiver: Waiver,
  status: WaiverStatus | null,
): boolean {
  if (!status || !status.signed) return true;
  return status.version !== waiver.version;
}

export type { Waiver, WaiverStatus };
