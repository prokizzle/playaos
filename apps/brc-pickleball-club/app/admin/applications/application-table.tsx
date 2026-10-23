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
import {
  DataTable,
  DataTableColumnHeader,
  DataTablePagination,
  DataTableViewOptions,
} from "@playaos/ui";

import type { EnrichedApplication } from "@/lib/playaos/applications";
import { StatusBadge } from "./_components/StatusBadge";

function CustomFields({ fields }: { fields: Record<string, unknown> | null | undefined }) {
  if (!fields || Object.keys(fields).length === 0) return <span className="text-court/40">—</span>;

  const prioritized = Object.entries(fields).filter(([, v]) => v !== null && v !== "");

  return (
    <div className="max-w-xs space-y-1">
      {prioritized.slice(0, 3).map(([key, value]) => (
        <div key={key} className="flex gap-2 text-xs">
          <span className="font-medium text-court/50">{key.replace(/_/g, " ")}:</span>
          <span className="text-court/80">
            {Array.isArray(value) ? value.join(", ") : typeof value === "string" ? value : JSON.stringify(value)}
          </span>
        </div>
      ))}
      {prioritized.length > 3 && (
        <span className="text-court/40 text-xs">+{prioritized.length - 3} more</span>
      )}
    </div>
  );
}

function fullName(a: EnrichedApplication): string {
  return [a.member?.firstName ?? a.firstName, a.member?.lastName ?? a.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();
}

const columns: ColumnDef<EnrichedApplication>[] = [
  {
    id: "Name",
    accessorFn: (a) => fullName(a),
    enableHiding: false,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Name" className={columnHeaderClass} />,
    cell: ({ row }) => (
      <Link
        href={`/admin/applications/${row.original.id}`}
        className="font-medium text-court hover:underline"
      >
        {fullName(row.original) || "—"}
      </Link>
    ),
  },
  {
    id: "Email",
    accessorFn: (a) => a.member?.email ?? a.email ?? "",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Email" className={columnHeaderClass} />,
    cell: ({ row }) => (
      <span className="text-court/70">{row.original.member?.email ?? row.original.email ?? "—"}</span>
    ),
  },
  {
    id: "Status",
    accessorFn: (a) => a.status ?? "",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Status" className={columnHeaderClass} />,
    cell: ({ row }) => <StatusBadge status={row.original.status} />,
  },
  {
    id: "Custom fields",
    accessorFn: (a) => a.customFields ?? null,
    enableSorting: false,
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Custom fields" className={columnHeaderClass} />
    ),
    cell: ({ row }) => <CustomFields fields={row.original.customFields} />,
  },
  {
    id: "Submitted",
    accessorFn: (a) => a.submittedAt ?? "",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Submitted" className={columnHeaderClass} />,
    cell: ({ row }) => (
      <span className="text-court/50">
        {row.original.submittedAt ? new Date(row.original.submittedAt).toLocaleDateString() : "—"}
      </span>
    ),
  },
];

// The @playaos/ui DataTable components are headless — they render bare
// <table>/<th>/<td>/<button> with no internal classes. We style the whole
// tree via Tailwind v4 descendant selectors on the single `className` prop
// each component exposes, mapped to the BRC court/cream palette.

const columnHeaderClass = [
  "[&_button]:inline-flex [&_button]:items-center [&_button]:gap-1 [&_button]:text-court [&_button:hover]:text-court-dark",
  "[&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:opacity-60",
  "[&>div]:relative",
  "[&_ul]:absolute [&_ul]:left-0 [&_ul]:top-full [&_ul]:z-20 [&_ul]:mt-1 [&_ul]:min-w-[9rem] [&_ul]:list-none [&_ul]:rounded-md [&_ul]:border [&_ul]:border-court/15 [&_ul]:bg-white [&_ul]:py-1 [&_ul]:shadow-lg",
  "[&_ul_button]:flex [&_ul_button]:w-full [&_ul_button]:items-center [&_ul_button]:gap-2 [&_ul_button]:px-3 [&_ul_button]:py-1.5 [&_ul_button]:text-left [&_ul_button]:font-normal [&_ul_button]:text-court [&_ul_button:hover]:bg-court/5",
].join(" ");

const tableClass = [
  "w-full rounded-lg border border-court/15 bg-white",
  "[&_table]:w-full [&_table]:text-left [&_table]:text-sm",
  "[&_thead]:border-b [&_thead]:border-court/15 [&_thead]:bg-court/5",
  "[&_th]:px-4 [&_th]:py-3 [&_th]:font-medium [&_th]:align-bottom [&_th]:whitespace-nowrap",
  "[&_tbody_tr]:border-b [&_tbody_tr]:border-court/10 [&_tbody_tr:last-child]:border-0",
  "[&_tbody_tr:hover]:bg-court/5",
  "[&_td]:px-4 [&_td]:py-3 [&_td]:align-top",
].join(" ");

const viewOptionsClass = [
  "relative",
  "[&>button]:inline-flex [&>button]:items-center [&>button]:gap-2 [&>button]:rounded-md [&>button]:border [&>button]:border-court/20 [&>button]:bg-white [&>button]:px-3 [&>button]:py-2 [&>button]:text-sm [&>button]:text-court [&>button:hover]:bg-court/5",
  "[&_svg]:h-4 [&_svg]:w-4",
  "[&>div]:absolute [&>div]:right-0 [&>div]:top-full [&>div]:z-20 [&>div]:mt-1 [&>div]:min-w-[12rem] [&>div]:rounded-md [&>div]:border [&>div]:border-court/15 [&>div]:bg-white [&>div]:p-2 [&>div]:shadow-lg",
  "[&>div_p]:px-1 [&>div_p]:pb-1 [&>div_p]:text-xs [&>div_p]:font-medium [&>div_p]:text-court/50",
  "[&_label]:flex [&_label]:items-center [&_label]:gap-2 [&_label]:rounded [&_label]:px-1 [&_label]:py-1 [&_label]:text-sm [&_label]:capitalize [&_label:hover]:bg-court/5",
].join(" ");

const paginationClass = [
  "mt-4 flex flex-wrap items-center justify-between gap-4 text-court/70 text-sm",
  "[&>div:last-child]:flex [&>div:last-child]:flex-wrap [&>div:last-child]:items-center [&>div:last-child]:gap-4",
  "[&>div:last-child>div:first-child]:flex [&>div:last-child>div:first-child]:items-center [&>div:last-child>div:first-child]:gap-2",
  "[&>div:last-child>div:last-child]:flex [&>div:last-child>div:last-child]:items-center [&>div:last-child>div:last-child]:gap-1",
  "[&_select]:rounded-md [&_select]:border [&_select]:border-court/20 [&_select]:bg-white [&_select]:px-2 [&_select]:py-1 [&_select]:text-court",
  "[&_button]:inline-flex [&_button]:items-center [&_button]:justify-center [&_button]:rounded-md [&_button]:border [&_button]:border-court/20 [&_button]:bg-white [&_button]:p-1.5 [&_button]:text-court [&_button:hover]:bg-court/5 [&_button:disabled]:pointer-events-none [&_button:disabled]:opacity-40",
  "[&_button_svg]:h-4 [&_button_svg]:w-4",
].join(" ");

export function ApplicationTable({ applications }: { applications: EnrichedApplication[] }) {
  const [globalFilter, setGlobalFilter] = useState<string>("");
  const [sorting, setSorting] = useState<SortingState>([{ id: "Submitted", desc: true }]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});

  const table = useReactTable({
    data: applications,
    columns,
    state: { globalFilter, sorting, columnVisibility },
    onGlobalFilterChange: setGlobalFilter,
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    globalFilterFn: (row, _columnId, value) => {
      const q = String(value).trim().toLowerCase();
      if (!q) return true;
      const a = row.original;
      return [a.member?.name, fullName(a), a.member?.email, a.email].some(
        (s) => typeof s === "string" && s.toLowerCase().includes(q),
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
          placeholder="Filter by name or email..."
          aria-label="Filter applications by name or email"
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
        emptyCell={<span className="block py-5 text-center text-court/40">No applications found.</span>}
      />

      <DataTablePagination table={table} pageSizeOptions={[10, 20, 50]} className={paginationClass} />
    </div>
  );
}
