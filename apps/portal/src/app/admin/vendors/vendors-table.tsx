"use client";

import Link from "next/link";

import { DataTable } from "@playa-os/portal-ui/data-table/data-table";
import { DataTableColumnHeader } from "@playa-os/portal-ui/data-table/data-table-column-header";
import { DataTablePagination } from "@playa-os/portal-ui/data-table/data-table-pagination";
import { useDataTableInstance } from "@playa-os/portal-ui/hooks/use-data-table-instance";
import { Card } from "@playaos/ui-kit";
import type { LegacyColumnDef } from "@tanstack/react-table/legacy";

import type { VendorTableRow } from "./types";
import { serviceTypeLabels, vendorTypeLabels } from "./types";

const columns: LegacyColumnDef<VendorTableRow>[] = [
  {
    accessorKey: "name",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
    cell: ({ row }) => (
      <Link href={`/admin/vendors/${row.original.id}`} className="link link-hover font-medium">
        {row.original.name}
      </Link>
    ),
  },
  {
    accessorKey: "vendor_type",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
    cell: ({ row }) => {
      const type = row.original.vendor_type;
      if (!type) return "-";
      return (
        <span className={`badge ${type === "on_playa" ? "badge-secondary" : "badge-ghost"}`}>
          {vendorTypeLabels[type as keyof typeof vendorTypeLabels] ?? type}
        </span>
      );
    },
  },
  {
    accessorKey: "service_type",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Service" />,
    cell: ({ row }) => (
      <span className="badge badge-outline">
        {serviceTypeLabels[row.original.service_type as keyof typeof serviceTypeLabels] ?? row.original.service_type}
      </span>
    ),
  },
  {
    accessorKey: "quote_amount",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Quote" />,
    cell: ({ row }) => {
      const amount = row.original.quote_amount;
      return amount != null ? <span className="font-mono">${amount.toLocaleString()}</span> : "-";
    },
  },
  {
    accessorKey: "total_due",
    header: ({ column }) => <DataTableColumnHeader column={column} title="Balance Due" />,
    cell: ({ row }) => <span className="font-mono">${row.original.total_due.toLocaleString()}</span>,
  },
  {
    accessorKey: "percent_paid",
    header: ({ column }) => <DataTableColumnHeader column={column} title="% Paid" />,
    cell: ({ row }) => {
      const pct = row.original.percent_paid;
      return <span className={pct >= 100 ? "text-success" : ""}>{pct}%</span>;
    },
  },
  {
    accessorKey: "has_overdue",
    header: "Status",
    enableSorting: false,
    cell: ({ row }) => {
      if (row.original.has_overdue) {
        return <span className="badge badge-error">Overdue</span>;
      }
      if (row.original.payment_count === 0) {
        return <span className="badge badge-ghost">No payments</span>;
      }
      if (row.original.percent_paid >= 100) {
        return <span className="badge badge-success">Paid</span>;
      }
      return <span className="badge badge-warning">Pending</span>;
    },
  },
];

interface VendorsTableProps {
  vendors: VendorTableRow[];
}

export function VendorsTable({ vendors }: VendorsTableProps) {
  const table = useDataTableInstance({
    data: vendors,
    columns,
    enableRowSelection: false,
    defaultPageSize: 20,
  });

  return (
    <div className="space-y-4">
      <Card noPadding className="overflow-hidden">
        <DataTable table={table} columns={columns} />
      </Card>
      <DataTablePagination table={table} />
    </div>
  );
}
