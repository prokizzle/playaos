import type { EmailLog, TabKey } from "@/app/(portal)/admin/email/delivery/page";
import { RETRY_ALL_LIMIT } from "@/lib/email/retry-config";
import { RETRYABLE_TEMPLATE_IDS } from "@/lib/email/retry-template-ids";
import { createServiceClient } from "@/lib/supabase/server";

const PAGE_SIZE = 25;
const TABS = {
  failed: { statuses: ["failed", "bounced", "complained"] },
  queued: { statuses: ["queued"] },
  succeeded: { statuses: ["sent", "delivered"] },
  retried: { statuses: ["retried"] },
};
function isRetryableEmailLog(log: { recipient_email: unknown; template_id: string | null }) {
  return (
    typeof log.recipient_email === "string" &&
    log.recipient_email.trim() !== "" &&
    log.template_id !== null &&
    (RETRYABLE_TEMPLATE_IDS as readonly string[]).includes(log.template_id)
  );
}

interface SupabaseResultWithError {
  error: Error | { message?: string } | null;
}

function assertNoSupabaseErrors(results: SupabaseResultWithError[], message: string): void {
  const failedResult = results.find((result) => result.error);
  if (failedResult?.error) {
    throw new Error(message, { cause: failedResult.error });
  }
}

export async function getDeliveryPage(tab: TabKey, page: number) {
  const supabase = createServiceClient();
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  // Phase 1: run all count queries in parallel to determine pagination bounds
  const [sentResult, deliveredResult, failedResult, queuedResult, retryableCountResult, tabCountResults] =
    await Promise.all([
      supabase.from("email_logs").select("*", { count: "exact", head: true }).gte("sent_at", sevenDaysAgo),
      supabase
        .from("email_logs")
        .select("*", { count: "exact", head: true })
        .in("status", ["sent", "delivered"])
        .gte("sent_at", sevenDaysAgo),
      supabase
        .from("email_logs")
        .select("*", { count: "exact", head: true })
        .in("status", [...TABS.failed.statuses])
        .gte("sent_at", sevenDaysAgo),
      supabase.from("email_logs").select("*", { count: "exact", head: true }).eq("status", "queued"),
      supabase
        .from("email_logs")
        .select("recipient_email, template_id")
        .in("status", ["failed", "queued"])
        .in("template_id", [...RETRYABLE_TEMPLATE_IDS])
        .not("recipient_email", "is", null)
        .neq("recipient_email", ""),
      // Tab counts
      Promise.all(
        (Object.keys(TABS) as TabKey[]).map((key) =>
          supabase
            .from("email_logs")
            .select("*", { count: "exact", head: true })
            .in("status", [...TABS[key].statuses]),
        ),
      ),
    ]);

  assertNoSupabaseErrors(
    [sentResult, deliveredResult, failedResult, queuedResult, retryableCountResult, ...tabCountResults],
    "Failed to load email delivery counts",
  );

  const totalSent = sentResult.count ?? 0;
  const succeededSent = deliveredResult.count ?? 0;
  const failed = failedResult.count ?? 0;
  const queued = queuedResult.count ?? 0;
  // The query pre-filters supported templates and non-empty recipients; the predicate also rejects whitespace-only data.
  const retryableCount = Math.min(
    (retryableCountResult.data ?? []).filter(isRetryableEmailLog).length,
    RETRY_ALL_LIMIT,
  );
  const successRate = totalSent > 0 ? Math.round((succeededSent / totalSent) * 100) : 0;

  const tabCounts = {} as Record<TabKey, number>;
  let i = 0;
  for (const key of Object.keys(TABS) as TabKey[]) {
    tabCounts[key] = tabCountResults[i].count ?? 0;
    i++;
  }
  const tabTotal = tabCounts[tab];

  // Clamp page to valid range before querying
  const maxPage = Math.max(1, Math.ceil(tabTotal / PAGE_SIZE));
  const safePage = Math.min(page, maxPage);

  // Phase 2: fetch paginated logs using the clamped page
  const logsResult = await supabase
    .from("email_logs")
    .select("id, recipient_email, subject, email_type, template_id, status, error, retry_count, sent_at, created_at")
    .in("status", [...TABS[tab].statuses])
    .order(tab === "queued" ? "created_at" : "sent_at", { ascending: tab === "queued" })
    .range((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE - 1);

  if (logsResult.error) {
    throw new Error("Failed to load email logs", { cause: logsResult.error });
  }

  const logs = (logsResult.data ?? []) as unknown as EmailLog[];

  return { logs, totalSent, succeededSent, failed, queued, retryableCount, successRate, tabCounts, tabTotal, safePage };
}
