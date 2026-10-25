"use client";

import { useState } from "react";
import type { SortingState } from "@tanstack/react-table";
type VisibilityState = Record<string, boolean>;
import Link from "next/link";
import {
  type LegacyColumnDef as ColumnDef,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useLegacyTable as useReactTable,
} from "@tanstack/react-table/legacy";
import { DataTable, DataTableColumnHeader, DataTablePagination, DataTableViewOptions } from "@playaos/ui";
import type { AdminApplicationAuditEvent } from "@/lib/playaos/admin-operations";
import { EVENT_LABEL, statusLabel } from "@/lib/playaos/event-labels";
import { columnHeaderClass, tableClass, viewOptionsClass, paginationClass } from "@/app/admin/_components/table-styles";

// --- enriched event type ---

export type EnrichedAuditEvent = AdminApplicationAuditEvent & {
  applicantName: string;
  /** Pre-computed sort key to avoid Date.parse in the sort comparator. */
  timestampMs: number;
};

// --- helpers ---

function eventDetails(e: EnrichedAuditEvent): string {
  switch (e.type) {
    case "status_change": {
      const target = e.toStatus ?? (typeof e.metadata?.status === "string" ? e.metadata.status : undefined);
      return target
        ? e.fromStatus
          ? `${statusLabel(e.fromStatus)} → ${statusLabel(target)}`
          : `Changed to ${statusLabel(target)}`
        : "Status changed";
    }
    case "note_added": {
      const body = typeof e.metadata?.body === "string" ? e.metadata.body : "";
      return body.slice(0, 120) || "Added a note";
    }
    case "tags_updated":
      return Array.isArray(e.metadata?.tags) ? (e.metadata.tags as string[]).join(", ") : "Updated tags";
    case "score_set":
      return `Score: ${e.metadata?.value ?? "—"}`;
    default:
      return "";
  }
}

// --- columns (module scope — no component state dependency) ---

const columns: ColumnDef<EnrichedAuditEvent>[] = [
  {
    id: "Timestamp",
    accessorFn: (e) => e.timestampMs,
    sortFn: "basic",
    enableHiding: false,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Timestamp" className={columnHeaderClass} />,
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-court/70 text-xs">
        {new Date(row.getValue<number>("Timestamp")).toLocaleString()}
      </span>
    ),
  },
  {
    id: "Application",
    accessorFn: (e) => e.applicantName,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Application" className={columnHeaderClass} />,
    cell: ({ row }) => (
      <Link
        href={`/admin/applications/${row.original.applicationId}`}
        className="font-medium text-court hover:underline"
      >
        {row.original.applicantName}
      </Link>
    ),
  },
  {
    id: "Actor",
    accessorFn: (e) => e.actorName ?? "",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Actor" className={columnHeaderClass} />,
    cell: ({ row }) => <span className="text-court/70">{row.original.actorName || "—"}</span>,
  },
  {
    id: "Event",
    accessorFn: (e) => EVENT_LABEL[e.type] ?? e.type,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Event" className={columnHeaderClass} />,
    cell: ({ row }) => <span className="text-court/70">{row.getValue<string>("Event")}</span>,
  },
  {
    id: "Details",
    accessorFn: (e) => eventDetails(e),
    enableSorting: false,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Details" className={columnHeaderClass} />,
    cell: ({ row }) => (
      <span className="max-w-xs truncate text-court/60 text-xs">{row.getValue<string>("Details")}</span>
    ),
  },
];

// --- component ---

export function AuditTable({ events }: { events: EnrichedAuditEvent[] }) {
  const [globalFilter, setGlobalFilter] = useState<string>("");
  const [sorting, setSorting] = useState<SortingState>([{ id: "Timestamp", desc: true }]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});

  const table = useReactTable({
    data: events,
    columns,
    state: { globalFilter, sorting, columnVisibility },
    onGlobalFilterChange: setGlobalFilter,
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    globalFilterFn: (row, _columnId, value) => {
      const q = String(value).trim().toLowerCase();
      if (!q) return true;
      const e = row.original;
      return [e.applicantName, e.actorName, EVENT_LABEL[e.type], eventDetails(e)].some((s) =>
        (s ?? "").toLowerCase().includes(q),
      );
    },
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageIndex: 0, pageSize: 20 } },
  });

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <input
          type="text"
          placeholder="Filter by name, actor, or event…"
          aria-label="Filter audit events"
          className="w-full max-w-sm rounded-md border border-court/20 bg-white px-3 py-2 text-sm"
          value={globalFilter}
          onChange={(e) => setGlobalFilter(e.target.value)}
        />
        <DataTableViewOptions table={table} className={viewOptionsClass} />
      </div>

      <DataTable
        table={table}
        columns={columns}
        className={tableClass}
        emptyCell={<span className="block py-5 text-center text-court/40">No audit events found.</span>}
      />

      <DataTablePagination table={table} pageSizeOptions={[10, 20, 50]} className={paginationClass} />
    </div>
  );
}
