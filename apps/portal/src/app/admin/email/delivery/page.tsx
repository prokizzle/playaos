import { Suspense } from "react";

import Link from "next/link";

import { dbAdmin } from "@playa-os/db/client";
import { emailRetries } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { Button, Card } from "@playaos/ui-kit";
import { and, count, desc, eq, gte, ilike, inArray, lte } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";

import { PageSkeleton } from "@/components/skeletons";

import { retryAllFailed, retryEmail } from "../actions";
import { DeliveryFilters } from "./delivery-filters";
import { buildDeliveryQuery, parseDateBoundaries } from "./delivery-filters-helpers";
import { RetryAllButton, RetryButton } from "./retry-buttons";

const PAGE_SIZE = 25;

// Status groups → tabs. Each tab folds several email_retries.status values
// into one delivery-state bucket. Badge classes are static strings so
// Tailwind's build-time scanner keeps them.
const TABS = [
  { key: "pending", label: "Pending", statuses: ["pending", "in_progress"] },
  { key: "bounced", label: "Bounced", statuses: ["soft_bounced", "hard_bounced"] },
  { key: "failed", label: "Failed", statuses: ["complained", "suppressed", "dead"] },
  { key: "delivered", label: "Delivered", statuses: ["delivered"] },
] as const;

type TabKey = (typeof TABS)[number]["key"];

// Per-status badge colors for the table cell.
const STATUS_BADGE: Record<string, string> = {
  pending: "badge-warning",
  in_progress: "badge-info",
  delivered: "badge-success",
  soft_bounced: "badge-warning",
  hard_bounced: "badge-error",
  complained: "badge-error",
  suppressed: "badge-error",
  dead: "badge-error",
};

// Statuses the retry actions can actually re-queue (mirrors retryEmail /
// retryAllFailed, which only reset pending / soft_bounced rows).
const RETRYABLE = new Set<string>(["pending", "soft_bounced"]);

interface SearchParams {
  status?: string;
  page?: string;
  from?: string;
  to?: string;
  q?: string;
}

function resolveTab(status: string | undefined): TabKey {
  return TABS.find((t) => t.key === status)?.key ?? "pending";
}

async function DeliveryContent({ orgId, searchParams }: { orgId: string; searchParams: SearchParams }) {
  const activeTab = resolveTab(searchParams.status);
  const tabStatuses = TABS.find((t) => t.key === activeTab)?.statuses ?? TABS[0].statuses;
  const requestedPage = Math.max(1, Number.parseInt(searchParams.page ?? "1", 10) || 1);

  // Date-range + recipient filters, shared by the badge counts and the row list
  // so the tab counts reflect what the filtered list actually contains.
  const { fromIso, toIso } = parseDateBoundaries(searchParams.from, searchParams.to);
  const search = searchParams.q?.trim();
  const filterConds = [
    search ? ilike(emailRetries.recipientAddress, `%${search}%`) : undefined,
    fromIso ? gte(emailRetries.updatedAt, fromIso) : undefined,
    toIso ? lte(emailRetries.updatedAt, toIso) : undefined,
  ].filter((c): c is NonNullable<typeof c> => c !== undefined);
  // Suffix carried on tab/pagination links so navigation preserves the filters.
  const filterSuffix = buildDeliveryQuery({ from: searchParams.from, to: searchParams.to, q: searchParams.q });

  // One grouped count query powers every tab badge.
  const counts = await dbAdmin
    .select({ status: emailRetries.status, total: count() })
    .from(emailRetries)
    .where(and(eq(emailRetries.orgId, orgId), ...filterConds))
    .groupBy(emailRetries.status);
  const countByStatus = new Map(counts.map((c) => [c.status, Number(c.total)]));
  const tabCount = (key: TabKey) =>
    (TABS.find((t) => t.key === key)?.statuses ?? []).reduce((sum, s) => sum + (countByStatus.get(s) ?? 0), 0);

  const totalForTab = tabCount(activeTab);
  const totalPages = Math.max(1, Math.ceil(totalForTab / PAGE_SIZE));
  // Clamp the requested page into range so an out-of-range ?page= (e.g. after a
  // tab switch to a smaller result set) lands on the last page, not an empty view.
  const page = Math.min(requestedPage, totalPages);
  const offset = (page - 1) * PAGE_SIZE;

  const rows = await dbAdmin
    .select()
    .from(emailRetries)
    .where(and(eq(emailRetries.orgId, orgId), inArray(emailRetries.status, [...tabStatuses]), ...filterConds))
    .orderBy(desc(emailRetries.updatedAt))
    .limit(PAGE_SIZE)
    .offset(offset);

  // Bulk retry only makes sense where retryable rows live.
  const showBulkRetry = activeTab === "pending" || activeTab === "bounced";

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <Button asChild variant="ghost" size="sm">
          <Link href="/admin/email" aria-label="Back to email">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
        <h1 className="font-bold text-2xl">Email Delivery</h1>
      </div>

      <div role="tablist" className="tabs tabs-bordered items-center">
        {TABS.map((t) => (
          <Link
            key={t.key}
            role="tab"
            href={`/admin/email/delivery?status=${t.key}${filterSuffix ? `&${filterSuffix}` : ""}`}
            className={`tab ${t.key === activeTab ? "tab-active" : ""}`}
            aria-selected={t.key === activeTab}
          >
            {t.label}
            <span className="badge badge-sm ml-2">{tabCount(t.key)}</span>
          </Link>
        ))}
        {showBulkRetry ? (
          <div className="ml-auto">
            <RetryAllButton action={retryAllFailed} />
          </div>
        ) : null}
      </div>

      <DeliveryFilters />

      <Card noPadding>
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Recipient</th>
                <th>Status</th>
                <th className="hidden sm:table-cell">Attempts</th>
                <th className="hidden md:table-cell">Next retry</th>
                <th className="hidden lg:table-cell">Last error</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="max-w-xs truncate font-medium">{r.recipientAddress}</td>
                  <td>
                    <span className={`badge badge-outline ${STATUS_BADGE[r.status] ?? "badge-ghost"}`}>{r.status}</span>
                  </td>
                  <td className="hidden sm:table-cell">{r.retryCount}</td>
                  <td className="hidden text-sm md:table-cell">
                    {r.nextRetryAt ? new Date(r.nextRetryAt).toLocaleString() : "—"}
                  </td>
                  <td className="hidden max-w-xs truncate text-base-content/60 text-sm lg:table-cell">
                    {r.lastSmtpCode ? `${r.lastSmtpCode} ` : ""}
                    {r.lastSmtpMessage ?? "—"}
                  </td>
                  <td className="text-right">
                    {RETRYABLE.has(r.status) ? <RetryButton emailRetryId={r.id} action={retryEmail} /> : null}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-base-content/60">
                    No emails in this state.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {totalPages > 1 ? (
        <div className="flex items-center justify-between">
          <span className="text-base-content/60 text-sm">
            Page {page} of {totalPages} · {totalForTab} total
          </span>
          <div className="join">
            <Button asChild variant="outline" size="sm" className={`join-item ${page <= 1 ? "btn-disabled" : ""}`}>
              <Link
                href={`/admin/email/delivery?status=${activeTab}&page=${page - 1}${filterSuffix ? `&${filterSuffix}` : ""}`}
                aria-disabled={page <= 1}
                tabIndex={page <= 1 ? -1 : undefined}
              >
                Prev
              </Link>
            </Button>
            <Button
              asChild
              variant="outline"
              size="sm"
              className={`join-item ${page >= totalPages ? "btn-disabled" : ""}`}
            >
              <Link
                href={`/admin/email/delivery?status=${activeTab}&page=${page + 1}${filterSuffix ? `&${filterSuffix}` : ""}`}
                aria-disabled={page >= totalPages}
                tabIndex={page >= totalPages ? -1 : undefined}
              >
                Next
              </Link>
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default async function EmailDeliveryPage(props: { searchParams: Promise<SearchParams> }) {
  // Admin entry-gate runs before any data access. Resolving it here (not in
  // the Suspense child) means the auth gate is enforced up front and the
  // child element's DB queries never execute for a rejected request.
  const { orgId } = await requireAdminContext();
  const searchParams = await props.searchParams;

  return (
    <Suspense fallback={<PageSkeleton />}>
      <DeliveryContent orgId={orgId} searchParams={searchParams} />
    </Suspense>
  );
}
