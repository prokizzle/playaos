import Link from "next/link";

import { ArrowLeft, CheckCircle, Clock, Mail, XCircle } from "lucide-react";

import { dismissQueuedEmail, retryAllFailed, retryEmail } from "@/app/(portal)/admin/email/delivery/actions";
import { PageHeader } from "@/components/page-header";
import { getNonRetryableTemplateReason, RETRYABLE_TEMPLATE_IDS } from "@/lib/email/retry-template-ids";
import { requirePlayaosAdmin } from "@/lib/playaos/request";
import { cn } from "@/lib/utils";

import { DismissEmailButton } from "./dismiss-button";
import { RetryAllButton } from "./retry-all-button";
import { RetryEmailButton } from "./retry-button";

export interface EmailLog {
  id: string;
  recipient_email: string | null;
  subject: string;
  email_type: string;
  template_id: string | null;
  status: string;
  error: string | null;
  retry_count: number;
  sent_at: string | null;
  created_at: string;
}

export const PAGE_SIZE = 25;

export const TABS = {
  failed: { label: "Failed", statuses: ["failed", "bounced", "complained"] },
  queued: { label: "Queued", statuses: ["queued"] },
  succeeded: { label: "Succeeded", statuses: ["sent", "delivered"] },
  retried: { label: "Retried", statuses: ["retried"] },
} as const;

export type TabKey = keyof typeof TABS;

/**
 * Guards arbitrary query-string tab values before they are used to index tab configuration.
 */
export function isTabKey(value: string | undefined): value is TabKey {
  return value !== undefined && Object.hasOwn(TABS, value);
}

const STATUS_BADGE: Record<string, { className: string; label: string }> = {
  sent: { className: "badge-success", label: "Sent" },
  delivered: { className: "badge-success", label: "Delivered" },
  failed: { className: "badge-error", label: "Failed" },
  bounced: { className: "badge-error", label: "Bounced" },
  complained: { className: "badge-error", label: "Complained" },
  queued: { className: "badge-warning", label: "Queued" },
  retried: { className: "badge-success badge-outline", label: "Retried" },
};

const RETRYABLE_TEMPLATE_ID_SET = new Set<string>(RETRYABLE_TEMPLATE_IDS);

type RetryEligibilityLog = Pick<EmailLog, "template_id"> & { recipient_email: unknown };

/**
 * Checks for a usable recipient value while tolerating unexpected runtime data shapes.
 */
const hasRetryableRecipientEmail = (recipientEmail: unknown): recipientEmail is string => {
  return typeof recipientEmail === "string" && recipientEmail.trim() !== "";
};

/**
 * Returns whether an email log has enough stored data and a registered renderer for retry.
 */
export const isRetryableEmailLog = (log: RetryEligibilityLog): boolean => {
  return (
    hasRetryableRecipientEmail(log.recipient_email) &&
    log.template_id !== null &&
    RETRYABLE_TEMPLATE_ID_SET.has(log.template_id)
  );
};

/**
 * Explains why a failed or queued email log cannot be retried automatically.
 */
export const getRetryUnavailableReason = (log: RetryEligibilityLog): string => {
  if (!hasRetryableRecipientEmail(log.recipient_email)) return "Missing recipient email.";
  return getNonRetryableTemplateReason(log.template_id);
};

/**
 * Renders a compact status badge for the delivery-state tabs and table rows.
 */
export function StatusBadge({ status }: { status: string }) {
  const config = STATUS_BADGE[status] ?? { className: "badge-ghost", label: status };
  return <span className={cn("badge badge-sm", config.className)}>{config.label}</span>;
}

/**
 * Renders email-delivery tab links with per-tab counts.
 */
export function TabNav({ active, counts }: { active: TabKey; counts: Record<TabKey, number> }) {
  return (
    <nav className="tabs tabs-bordered">
      {(Object.keys(TABS) as TabKey[]).map((key) => (
        <Link
          key={key}
          href={`?tab=${key}`}
          aria-current={active === key ? "page" : undefined}
          className={cn("tab gap-2", active === key && "tab-active")}
        >
          {TABS[key].label}
          <span className={cn("badge badge-sm", active === key ? "badge-neutral" : "badge-ghost")}>{counts[key]}</span>
        </Link>
      ))}
    </nav>
  );
}

/**
 * Renders bounded pagination controls for a delivery status tab.
 */
export function Pagination({ tab, page, total }: { tab: TabKey; page: number; total: number }) {
  const totalPages = Math.ceil(total / PAGE_SIZE);
  if (totalPages <= 1) return null;

  const safePage = Math.min(page, totalPages);

  // Generate visible page numbers without allocating a full array of totalPages
  const visiblePages: (number | "…")[] = [];
  // Always include page 1
  if (totalPages > 0) visiblePages.push(1);
  // Add leading ellipsis if there's a gap after page 1
  const windowStart = Math.max(2, safePage - 2);
  if (windowStart > 2) {
    visiblePages.push("…");
  }
  // Generate pages around current page (±2)
  for (let p = windowStart; p <= Math.min(totalPages - 1, safePage + 2); p++) {
    visiblePages.push(p);
  }
  if (
    visiblePages.length > 0 &&
    visiblePages[visiblePages.length - 1] !== "…" &&
    visiblePages[visiblePages.length - 1] !== totalPages &&
    (visiblePages[visiblePages.length - 1] as number) < totalPages - 1
  ) {
    visiblePages.push("…");
  }
  // Always include last page
  if (totalPages > 1 && visiblePages[visiblePages.length - 1] !== totalPages) {
    visiblePages.push(totalPages);
  }

  let ellipsisIdx = 0;
  const pageButtons = visiblePages.map((p) =>
    p === "…" ? (
      <span key={`ellipsis-${ellipsisIdx++}`} className="btn btn-ghost btn-sm join-item pointer-events-none">
        …
      </span>
    ) : (
      <Link
        key={p}
        href={`?tab=${tab}&page=${p}`}
        className={cn("btn btn-sm join-item", p === safePage ? "btn-neutral" : "btn-ghost")}
      >
        {p}
      </Link>
    ),
  );

  return (
    <div className="flex items-center justify-between border-base-300 border-t px-4 py-3">
      <span className="text-base-content/60 text-sm">
        {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, total)} of {total}
      </span>
      <div className="join">
        {safePage > 1 && (
          <Link
            href={`?tab=${tab}&page=${safePage - 1}`}
            aria-label="Previous page"
            className="btn btn-ghost btn-sm join-item"
          >
            ←
          </Link>
        )}
        {pageButtons}
        {safePage < totalPages && (
          <Link
            href={`?tab=${tab}&page=${safePage + 1}`}
            aria-label="Next page"
            className="btn btn-ghost btn-sm join-item"
          >
            →
          </Link>
        )}
      </div>
    </div>
  );
}

export default async function EmailDeliveryPage(props: { searchParams: Promise<{ tab?: string; page?: string }> }) {
  const { tab: rawTab, page: rawPage } = await props.searchParams;
  const tab: TabKey = isTabKey(rawTab) ? rawTab : "failed";
  const parsedPage = Number(rawPage);
  const page = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const { logs, totalSent, succeededSent, failed, queued, retryableCount, successRate, tabCounts, tabTotal, safePage } =
    await (await requirePlayaosAdmin()).communications.getDeliveryPage(tab, page);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link href="/admin/email" className="btn btn-ghost btn-sm" aria-label="Back to Email">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <PageHeader title="Email Delivery" />
        </div>
        {retryableCount > 0 && <RetryAllButton totalRetryable={retryableCount} actions={{ retryAllFailed }} />}
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="flex items-center gap-2 text-base-content/60">
              <Mail className="h-4 w-4" />
              <span className="text-sm">Total Sent (7d)</span>
            </div>
            <div className="font-bold text-2xl">{totalSent}</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="flex items-center gap-2 text-base-content/60">
              <CheckCircle className="h-4 w-4" />
              <span className="text-sm">Delivered</span>
            </div>
            <div className="font-bold text-2xl">
              {succeededSent} <span className="font-normal text-base-content/60 text-sm">({successRate}%)</span>
            </div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="flex items-center gap-2 text-base-content/60">
              <XCircle className={cn("h-4 w-4", failed > 0 && "text-error")} />
              <span className="text-sm">Failed</span>
            </div>
            <div className={cn("font-bold text-2xl", failed > 0 && "text-error")}>{failed}</div>
          </div>
        </div>
        <div className="card bg-base-100 shadow">
          <div className="card-body p-4">
            <div className="flex items-center gap-2 text-base-content/60">
              <Clock className="h-4 w-4" />
              <span className="text-sm">Queued</span>
            </div>
            <div className="font-bold text-2xl">{queued}</div>
          </div>
        </div>
      </div>

      {/* Tabbed Table */}
      <div className="card bg-base-100 shadow">
        <div className="border-base-300 border-b px-4 pt-4">
          <TabNav active={tab} counts={tabCounts} />
        </div>

        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Recipient</th>
                <th className="hidden sm:table-cell">Subject</th>
                <th className="hidden md:table-cell">Type</th>
                <th>Status</th>
                <th className="hidden sm:table-cell">{tab === "queued" ? "Queued At" : "Sent At"}</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => {
                const canRetry = isRetryableEmailLog(log);
                const displayTimestamp = tab === "queued" ? log.created_at : log.sent_at;

                return (
                  <tr key={log.id}>
                    <td className="text-sm">
                      <div>{log.recipient_email ?? "—"}</div>
                      <div className="text-base-content/50 text-xs sm:hidden">{log.subject}</div>
                    </td>
                    <td className="hidden max-w-xs truncate font-medium text-sm sm:table-cell">{log.subject}</td>
                    <td className="hidden md:table-cell">
                      <span className="badge badge-ghost badge-sm">{log.email_type}</span>
                    </td>
                    <td>
                      <div className="flex flex-col gap-1">
                        <StatusBadge status={log.status ?? "queued"} />
                        {log.error && (
                          <span className="max-w-xs truncate text-error text-xs" title={log.error}>
                            {log.error}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="hidden text-base-content/60 text-sm sm:table-cell">
                      {displayTimestamp ? new Date(displayTimestamp).toLocaleString() : "—"}
                    </td>
                    <td>
                      {(log.status === "queued" || log.status === "failed") && (
                        <div className="flex flex-col items-end gap-1">
                          {canRetry && <RetryEmailButton emailLogId={log.id} actions={{ retryEmail }} />}
                          {!canRetry && (
                            <span className="max-w-44 text-right text-base-content/60 text-xs">
                              Retry unavailable
                              <span className="sr-only">: {getRetryUnavailableReason(log)}</span>
                            </span>
                          )}
                          {log.status === "queued" && (
                            <DismissEmailButton emailLogId={log.id} actions={{ dismissQueuedEmail }} />
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-base-content/60">
                    No {TABS[tab].label.toLowerCase()} emails
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <Pagination tab={tab} page={safePage} total={tabTotal} />
      </div>
    </div>
  );
}
