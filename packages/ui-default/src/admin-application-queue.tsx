"use no memo";
"use client";

import { createContext, type ReactNode, useContext } from "react";

import type { ApplicationAdmin } from "@playaos/api-client";
import { DataTable } from "@playaos/ui";
import { getCoreRowModel, type LegacyColumnDef, useLegacyTable } from "@tanstack/react-table/legacy";

export type AdminApplicationQueueRow = Pick<
  ApplicationAdmin,
  | "id"
  | "status"
  | "email"
  | "firstName"
  | "lastName"
  | "createdAt"
  | "burningManBefore"
  | "referrer"
  | "workflowCapabilities"
>;
export interface AdminApplicationQueueProps {
  applications: AdminApplicationQueueRow[];
  getApplicationHref: (id: string) => string;
  renderActions?: (application: AdminApplicationQueueRow) => ReactNode;
  formatAppliedAt?: (value: string) => string;
  statusClassNames?: Record<string, string>;
  labels?: Partial<{
    applicant: string;
    referral: string;
    applied: string;
    status: string;
    actions: string;
    noReferral: string;
    firstTime: string;
    empty: string;
    view: string;
  }>;
  className?: string;
}
const DEFAULT_LABELS = {
  applicant: "Applicant",
  referral: "Referred By",
  applied: "Applied",
  status: "Status",
  actions: "Actions",
  noReferral: "No referral",
  firstTime: "First-time Burner",
  empty: "No applications",
  view: "View Details",
};
interface QueuePresentation {
  getApplicationHref: AdminApplicationQueueProps["getApplicationHref"];
  renderActions: AdminApplicationQueueProps["renderActions"];
  formatAppliedAt: AdminApplicationQueueProps["formatAppliedAt"];
  statusClassNames: Record<string, string>;
  labels: typeof DEFAULT_LABELS;
}
const QueueContext = createContext<QueuePresentation | null>(null);
function useQueuePresentation() {
  const value = useContext(QueueContext);
  if (!value) throw new Error("Application queue cells require their queue provider.");
  return value;
}
interface QueueCellProps {
  row: { original: AdminApplicationQueueRow };
}
function ApplicantCell({ row: { original: app } }: QueueCellProps) {
  const { getApplicationHref, labels } = useQueuePresentation();
  return (
    <div className="flex items-center gap-2">
      <div>
        <div className="font-medium">
          <a href={getApplicationHref(app.id)} className="hover:underline">
            {[app.firstName, app.lastName].filter(Boolean).join(" ") || app.email || "—"}
          </a>
        </div>
        <div className="text-base-content/60 text-sm">{app.email}</div>
      </div>
      {app.burningManBefore === false && (
        <span className="badge badge-warning badge-sm" title={labels.firstTime}>
          {labels.firstTime}
        </span>
      )}
    </div>
  );
}
function ReferralCell({ row }: QueueCellProps) {
  const { labels } = useQueuePresentation();
  return row.original.referrer?.name || <span className="text-base-content/60">{labels.noReferral}</span>;
}
function AppliedCell({ row }: QueueCellProps) {
  const { formatAppliedAt } = useQueuePresentation();
  const date = row.original.createdAt;
  if (!date || !Number.isFinite(new Date(date).getTime())) return "—";
  return (
    <time dateTime={date}>{formatAppliedAt ? formatAppliedAt(date) : new Date(date).toLocaleDateString("en-US")}</time>
  );
}
function StatusCell({ row }: QueueCellProps) {
  const { statusClassNames } = useQueuePresentation();
  return (
    <span className={`badge ${statusClassNames[row.original.status ?? ""] ?? ""}`}>
      {row.original.status?.replaceAll("_", " ") || "—"}
    </span>
  );
}
function ActionsCell({ row }: QueueCellProps) {
  const { renderActions, getApplicationHref, labels } = useQueuePresentation();
  return renderActions?.(row.original) ?? <a href={getApplicationHref(row.original.id)}>{labels.view}</a>;
}
/** Present supplied queue records; filtering, paging and mutation policy belong to the host/API. */
export function AdminApplicationQueue({
  applications,
  getApplicationHref,
  renderActions,
  formatAppliedAt,
  statusClassNames = {},
  labels: overrides,
  className,
}: AdminApplicationQueueProps) {
  const labels = { ...DEFAULT_LABELS, ...overrides };
  const columns: LegacyColumnDef<AdminApplicationQueueRow>[] = [
    { id: "applicant", header: labels.applicant, cell: ApplicantCell },
    { id: "referral", header: labels.referral, meta: { className: "hidden sm:table-cell" }, cell: ReferralCell },
    { id: "applied", header: labels.applied, meta: { className: "hidden sm:table-cell" }, cell: AppliedCell },
    { id: "status", header: labels.status, cell: StatusCell },
    { id: "actions", header: labels.actions, cell: ActionsCell },
  ];
  const table = useLegacyTable({
    data: applications,
    columns,
    getRowId: (row) => row.id,
    getCoreRowModel: getCoreRowModel(),
  });
  return (
    <QueueContext.Provider value={{ getApplicationHref, renderActions, formatAppliedAt, statusClassNames, labels }}>
      <DataTable
        table={table}
        columns={columns}
        className={`pb-40 [&_table]:table ${className ?? ""}`}
        emptyCell={labels.empty}
      />
    </QueueContext.Provider>
  );
}
