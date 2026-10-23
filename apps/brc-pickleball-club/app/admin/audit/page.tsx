// app/admin/audit/page.tsx
import Link from "next/link";
import { PageHeader } from "@playaos/ui";
import * as Sentry from "@sentry/nextjs";

import { listApplications, type EnrichedApplication } from "@/lib/playaos/applications";
import { getApplicationHistory } from "@/lib/playaos/application";
import { getSession } from "@/lib/playaos/session";
import { AuditTable, type EnrichedAuditEvent } from "./_components/audit-table";

// Auth-dependent, per-user audit data — cannot be statically generated.
export const dynamic = "force-dynamic";

export default async function AuditPage() {
  const ctx = await getSession();
  const token = ctx?.session?.accessToken;

  // Middleware gates /admin/* routes, so a missing token here is a race
  // condition (expired session, JWKS refresh lag, cookie cleared mid-request).
  // Show a clear auth error rather than an empty "No audit events" table.
  if (!token) {
    return (
      <div>
        <PageHeader
          title="Audit"
          className="mb-6"
          titleClassName="font-bold text-2xl text-court"
        />
        <div className="rounded border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900 text-sm">
          Your session has expired.{" "}
          <Link href="/sign-in?return_to=/admin/audit" className="underline">
            Sign in again
          </Link>{" "}
          to view the audit log.
        </div>
      </div>
    );
  }

  const allEvents: EnrichedAuditEvent[] = [];
  let listError: string | null = null;

  // listApplications() re-throws after Sentry-logging (unlike
  // getApplicationHistory which returns [] on failure). Catch it here so
  // the page still renders with whatever data we can collect.
  let apps: EnrichedApplication[] = [];
  try {
    apps = await listApplications();
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "audit-page-list-applications" },
    });
    listError = "Could not load the application list. The audit log may be incomplete.";
  }

  if (apps.length > 0) {
    // Build a name lookup — EnrichedApplication carries member.name from the API.
    const nameById = new Map<string, string>();
    for (const a of apps) {
      nameById.set(a.id, a.member?.name ?? "Unknown");
    }

    // Fetch history for every application in batches to avoid flooding the API.
    // Each getApplicationHistory call handles its own errors (Sentry + returns []),
    // so we only need to collect successful results. Rejected promises are
    // logged as a defense-in-depth measure — they should never happen today, but
    // if getApplicationHistory's error handling changes, we want to know.
    const BATCH = 10;
    for (let i = 0; i < apps.length; i += BATCH) {
      const chunk = apps.slice(i, i + BATCH);
      const settled = await Promise.allSettled(
        chunk.map((a) => getApplicationHistory(a.id, token)),
      );

      for (const result of settled) {
        if (result.status === "fulfilled") {
          for (const e of result.value) {
            allEvents.push({
              ...e,
              applicantName: nameById.get(e.applicationId) ?? "Unknown",
              timestampMs: new Date(e.timestamp).getTime(),
            });
          }
        } else {
          Sentry.captureException(result.reason, {
            level: "warning",
            tags: { kind: "playaos", op: "audit-page-history-rejected" },
          });
        }
      }
    }

    // Sort newest first (timestampMs pre-computed during enrichment above,
    // so the sort comparator avoids repeated Date.parse).
    allEvents.sort((a, b) => b.timestampMs - a.timestampMs);
  }

  return (
    <div>
      <PageHeader
        title="Audit"
        className="mb-6"
        titleClassName="font-bold text-2xl text-court"
      />
      {listError && (
        <div className="mb-4 rounded border border-amber-300 bg-amber-50 px-4 py-3 text-amber-900 text-sm">
          {listError}
        </div>
      )}
      <AuditTable events={allEvents} />
    </div>
  );
}
