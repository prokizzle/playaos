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

import type { EnrichedMember } from "@/lib/playaos/members";
import type { SheetdbRow } from "@/lib/sheetdb/read";

function fullName(m: EnrichedMember): string {
  return (
    m.name ?? [m.firstName, m.lastName].filter(Boolean).join(" ").trim()
  );
}

// Human-readable dues summary: status plus outstanding balance when owed.
function duesLabel(m: EnrichedMember): string {
  const d = m.dues;
  if (!d) return "—";
  const status = d.paymentStatus ?? "unknown";
  const balance = d.balance ?? d.amountOwed;
  if (balance && Number(balance) > 0) return `${status} · owes $${balance}`;
  return status;
}

function DuesCell({ member }: { member: EnrichedMember }) {
  const d = member.dues;
  if (!d) return <span className="text-court/40">—</span>;
  const owes = (d.balance ?? d.amountOwed) && Number(d.balance ?? d.amountOwed) > 0;
  return (
    <span className={owes ? "text-sunset" : "text-court/70"}>{duesLabel(member)}</span>
  );
}

function CampCell({ row }: { row: SheetdbRow | undefined }) {
  if (!row) return <span className="text-court/40">—</span>;
  const parts = [row.playa_name, row.pickleball_level].filter(Boolean);
  if (parts.length === 0) return <span className="text-court/40">—</span>;
  return (
    <div className="space-y-0.5 text-xs text-court/80">
      {row.playa_name && (
        <div>
          <span className="font-medium text-court/50">playa: </span>
          {row.playa_name}
        </div>
      )}
      {row.pickleball_level && (
        <div>
          <span className="font-medium text-court/50">level: </span>
          {row.pickleball_level}
        </div>
      )}
    </div>
  );
}

export function MemberTable({
  members,
  campByEmail,
}: {
  members: EnrichedMember[];
  campByEmail: Record<string, SheetdbRow>;
}) {
  const camp = (m: EnrichedMember) =>
    m.email ? campByEmail[m.email.toLowerCase()] : undefined;

  const columns: ColumnDef<EnrichedMember>[] = [
    {
      id: "Name",
      accessorFn: (m) => fullName(m),
      enableHiding: false,
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title="Name" className={columnHeaderClass} />
      ),
      cell: ({ row }) => (
        <Link href={`/admin/members/${row.original.id}`} className="font-medium text-court hover:underline">
          {fullName(row.original) || "—"}
        </Link>
      ),
    },
    {
      id: "Email",
      accessorFn: (m) => m.email ?? "",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title="Email" className={columnHeaderClass} />
      ),
      cell: ({ row }) => <span className="text-court/70">{row.original.email ?? "—"}</span>,
    },
    {
      id: "Role",
      accessorFn: (m) => m.role ?? "",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title="Role" className={columnHeaderClass} />
      ),
      cell: ({ row }) => (
        <span className="text-court/70 capitalize">{row.original.role ?? "—"}</span>
      ),
    },
    {
      id: "Status",
      accessorFn: (m) => m.status ?? "",
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title="Status" className={columnHeaderClass} />
      ),
      cell: ({ row }) => (
        <span className="text-court/70 capitalize">{row.original.status ?? "—"}</span>
      ),
    },
    {
      id: "Dues",
      accessorFn: (m) => duesLabel(m),
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title="Dues" className={columnHeaderClass} />
      ),
      cell: ({ row }) => <DuesCell member={row.original} />,
    },
    {
      id: "Camp",
      accessorFn: (m) => {
        const row = camp(m);
        return row ? `${row.playa_name} ${row.pickleball_level}` : "";
      },
      enableSorting: false,
      header: ({ column }) => (
        <DataTableColumnHeader column={column} title="Camp" className={columnHeaderClass} />
      ),
      cell: ({ row }) => <CampCell row={camp(row.original)} />,
    },
  ];

  const [globalFilter, setGlobalFilter] = useState<string>("");
  const [sorting, setSorting] = useState<SortingState>([{ id: "Name", desc: false }]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});

  const table = useReactTable({
    data: members,
    columns,
    state: { globalFilter, sorting, columnVisibility },
    onGlobalFilterChange: setGlobalFilter,
    onSortingChange: setSorting,
    onColumnVisibilityChange: setColumnVisibility,
    globalFilterFn: (row, _columnId, value) => {
      const q = String(value).trim().toLowerCase();
      if (!q) return true;
      const m = row.original;
      return [fullName(m), m.email, m.role].some(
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
          placeholder="Filter by name, email, or role..."
          aria-label="Filter members by name, email, or role"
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
        emptyCell={<span className="block py-5 text-center text-court/40">No members yet.</span>}
      />

      <DataTablePagination table={table} pageSizeOptions={[10, 20, 50]} className={paginationClass} />
    </div>
  );
}

// Styling mirrors app/admin/applications/application-table.tsx — the @playaos/ui
// DataTable components are headless, so the whole tree is styled via Tailwind
// descendant selectors on each component's single className prop.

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
