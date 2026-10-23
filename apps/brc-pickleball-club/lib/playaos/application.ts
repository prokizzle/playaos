import "server-only";
import * as Sentry from "@sentry/nextjs";
import { ApiClientError } from "@playaos/api-client";
import { listApplications, type EnrichedApplication } from "@/lib/playaos/applications";
import { playaos } from "./client";

export { type EnrichedApplication };

// ApplicationEvent is not yet exported from @playaos/api-client (0.8.0).
// Extract the type from the history() return so our consumers get the right shape.
type HistoryResponse = Awaited<ReturnType<typeof playaos.admin.applications.history>>;
export type ApplicationEvent = HistoryResponse["events"][number];

/**
 * Fetch a single application by ID. Delegates to listApplications so the
 * legacy member-enrichment fallback applies in both list and detail views.
 */
export async function getApplication(id: string): Promise<EnrichedApplication | null> {
  const apps = await listApplications();
  return apps.find((a) => a.id === id) ?? null;
}

/**
 * Fetch the audit timeline for an application (PLA-712).
 * Best-effort — returns an empty array on failure so the detail page still
 * renders the applicant data and annotation panel.
 */
export async function getApplicationHistory(
  id: string,
  idToken: string,
): Promise<ApplicationEvent[]> {
  try {
    const res = await playaos.admin.applications.history(id, {
      accessToken: idToken,
    });
    return res.events;
  } catch (err) {
    // 404 is expected for deleted/missing applications — not an error.
    if (err instanceof ApiClientError && /not found/i.test(String(err))) {
      Sentry.addBreadcrumb({
        message: `Application ${id} not found — returning empty history`,
        category: "playaos.application",
        level: "info",
      });
    } else {
      Sentry.captureException(err, {
        tags: { kind: "playaos", op: "application-history" },
      });
    }
    return [];
  }
}
