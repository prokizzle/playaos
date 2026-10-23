// lib/playaos/annotation.ts
// Server-only admin annotations for applications. Fetched in parallel with
// getApplication on the detail page; writes go through server actions.

import "server-only";
import * as Sentry from "@sentry/nextjs";
import { playaos } from "./client";
import type { ApplicationAnnotations } from "@playaos/api-client";

// Best-effort read — a failed annotation fetch must not blank the
// application detail page (annotations are auxiliary).
export async function getAnnotations(
  applicationId: string,
  idToken: string,
): Promise<ApplicationAnnotations | null> {
  try {
    return await playaos.admin.applications.getAnnotations(applicationId, {
      accessToken: idToken,
    });
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "annotations-get" },
    });
    return null;
  }
}

export type { ApplicationAnnotations };
