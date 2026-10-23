"use client";

import { useCallback, useMemo, useRef, useState } from "react";

import {
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  type LegacyColumnDef,
  useLegacyTable,
} from "@tanstack/react-table/legacy";
import type { ColumnFiltersState, SortingState } from "@tanstack/table-core";
import { format, parseISO } from "date-fns";
import { RotateCcw } from "lucide-react";

import { DataTable } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/data-table-column-header";
import { DataTablePagination } from "@/components/data-table/data-table-pagination";

export interface Transaction {
  id: string;
  date: string | null;
  memberName: string;
  memberEmail: string;
  description: string | null;
  duesType: string | null;
  amount: number;
  paymentMethod: string;
  status: string;
  paidByName?: string | null;
  paymentId?: string | null;
}

export interface TransactionsTableActions {
  refundPayment?: (paymentId: string) => Promise<{ success: boolean; error?: string }>;
}

interface TransactionsTableProps {
  transactions: Transaction[];
  actions?: TransactionsTableActions;
}

const duesTypeLabels: Record<string, string> = {
  base_dues: "Dues",
  standard_dues: "Standard Dues",
  supporter_dues: "Supporter Dues",
  patron_dues: "Patron Dues",
  rv_30amp: "RV 30A",
  rv_50amp: "RV 50A",
  donation: "Donation",
  other: "Other",
};

const duesTypeBadgeColors: Record<string, string> = {
  base_dues: "badge-primary",
  standard_dues: "badge-primary",
  supporter_dues: "badge-primary",
  patron_dues: "badge-primary",
  rv_30amp: "badge-info",
  rv_50amp: "badge-warning",
  donation: "badge-success",
  other: "badge-ghost",
};

const statusBadgeColors: Record<string, string> = {
  succeeded: "badge-success",
  pending: "badge-warning",
  failed: "badge-error",
  refunded: "badge-neutral",
};

export function formatTransactionDate(value: string | null): string {
  if (!value) return "-";
  const parsed = parseISO(value);
  if (Number.isNaN(parsed.getTime())) return "-";
  return format(parsed, "MMM d, yyyy");
}

export function TransactionsTable({ transactions, actions }: TransactionsTableProps) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [pendingRefundId, setPendingRefundId] = useState<string | null>(null);
  const [refundedPaymentIds, setRefundedPaymentIds] = useState<Set<string>>(new Set());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const openRefundModal = useCallback(
    (paymentId: string) => {
      if (refundingId) return;
      setPendingRefundId(paymentId);
      dialogRef.current?.showModal();
    },
    [refundingId],
  );

  // Only clears React state — called from the dialog's onClose event.
  // Do not call dialog.close() here; that would create a cycle.
  const handleDialogClose = useCallback(() => {
    setPendingRefundId(null);
  }, []);

  const closeRefundModal = useCallback(() => {
    dialogRef.current?.close();
    // State is cleaned up by handleDialogClose via the dialog's onClose event.
  }, []);

  const handleRefund = useCallback(async () => {
    if (!actions?.refundPayment || !pendingRefundId) return;
    setRefundingId(pendingRefundId);
    setErrorMsg(null);
    try {
      const res = await actions.refundPayment(pendingRefundId);
      if (res.success) {
        setRefundedPaymentIds((prev) => new Set([...prev, pendingRefundId]));
        closeRefundModal();
      } else {
        setErrorMsg(res.error || "Refund failed");
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Refund failed";
      setErrorMsg(message);
    } finally {
      setRefundingId(null);
    }
  }, [actions, pendingRefundId, closeRefundModal]);

  const getEffectiveStatus = useCallback(
    (tx: Transaction): string => {
      if (tx.paymentId && refundedPaymentIds.has(tx.paymentId)) return "refunded";
      return tx.status;
    },
    [refundedPaymentIds],
  );

  const columns = useMemo<LegacyColumnDef<Transaction>[]>(
    () => [
      {
        accessorKey: "date",
        meta: { className: "hidden lg:table-cell" },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Date" />,
        cell: ({ row }) => {
          const date = row.getValue("date") as string | null;
          return <div className="whitespace-nowrap">{formatTransactionDate(date)}</div>;
        },
      },
      {
        id: "member",
        accessorFn: (row) => `${row.memberName} ${row.memberEmail} ${row.description ?? ""}`,
        filterFn: (row, id, filterValue) => {
          const needle = String(filterValue ?? "").toLowerCase();
          if (!needle) return true;
          const haystack = String(row.getValue(id) ?? "").toLowerCase();
          return haystack.includes(needle);
        },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Member" />,
        cell: ({ row }) => {
          const tx = row.original;
          const dateLine = tx.date ? formatTransactionDate(tx.date) : "—";
          return (
            <div className="min-w-0 max-w-[min(100%,18rem)] lg:max-w-none">
              <p className="break-words font-medium">{tx.memberName}</p>
              <p className="text-base-content/60 text-sm lg:hidden">{dateLine}</p>
              <p className="break-words text-base-content/60 text-sm">{tx.memberEmail}</p>
              {tx.paidByName && <span className="badge badge-outline badge-sm mt-1">Paid by {tx.paidByName}</span>}
            </div>
          );
        },
      },
      {
        accessorKey: "duesType",
        header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
        cell: ({ row }) => {
          const type = row.getValue("duesType") as string | null;
          return (
            <span className={`badge badge-sm ${duesTypeBadgeColors[type || "other"] || "badge-ghost"}`}>
              {duesTypeLabels[type || "other"] || type || "Other"}
            </span>
          );
        },
        meta: { className: "hidden sm:table-cell" },
        filterFn: (row, id, value) => {
          return value.includes(row.getValue(id));
        },
      },
      {
        accessorKey: "description",
        header: "Description",
        meta: { className: "hidden md:table-cell" },
        cell: ({ row }) => (
          <div className="max-w-xs truncate text-base-content/80">{row.getValue("description") || "-"}</div>
        ),
      },
      {
        id: "status",
        accessorFn: (row) => getEffectiveStatus(row),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
        cell: ({ row }) => {
          const tx = row.original;
          const status = getEffectiveStatus(tx);
          return <span className={`badge badge-sm ${statusBadgeColors[status] || "badge-ghost"}`}>{status}</span>;
        },
        filterFn: (row, id, value) => {
          return value.includes(row.getValue(id));
        },
      },
      {
        accessorKey: "amount",
        meta: { className: "whitespace-nowrap" },
        header: ({ column }) => <DataTableColumnHeader column={column} title="Amount" className="justify-end" />,
        cell: ({ row }) => {
          const tx = row.original;
          const amount = row.getValue("amount") as number;
          const status = getEffectiveStatus(tx);
          return (
            <div
              className={`text-right font-medium ${status === "refunded" ? "text-base-content/40 line-through" : "text-success"}`}
            >
              ${amount.toLocaleString()}
            </div>
          );
        },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        meta: {
          className:
            "sticky end-0 z-[1] w-0 min-w-[7.5rem] border-s border-base-300 bg-base-100 align-top sm:min-w-0 lg:static lg:z-0 lg:w-auto lg:border-s-0 lg:bg-transparent",
        },
        cell: ({ row }) => {
          if (!actions?.refundPayment) return null;
          const tx = row.original;
          const status = getEffectiveStatus(tx);

          if (status !== "succeeded" || !tx.paymentId) return null;

          return (
            <div className="flex justify-end">
              <button
                type="button"
                className="btn btn-ghost sm:btn-xs inline-flex min-h-11 min-w-[5.5rem] touch-manipulation items-center justify-center gap-1.5 sm:min-h-8"
                onClick={() => openRefundModal(tx.paymentId as string)}
                disabled={!!refundingId}
                aria-label="Refund this payment"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0 sm:h-3 sm:w-3" aria-hidden="true" />
                <span>Refund</span>
              </button>
            </div>
          );
        },
      },
    ],
    [actions, getEffectiveStatus, openRefundModal, refundingId],
  );

  const table = useLegacyTable({
    data: transactions,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    onSortingChange: setSorting,
    getSortedRowModel: getSortedRowModel(),
    onColumnFiltersChange: setColumnFilters,
    getFilteredRowModel: getFilteredRowModel(),
    state: {
      sorting,
      columnFilters,
    },
    initialState: {
      pagination: {
        pageIndex: 0,
        pageSize: 10,
      },
    },
  });

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="alert alert-error alert-sm">
          <span>{errorMsg}</span>
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => setErrorMsg(null)}>
            Dismiss
          </button>
        </div>
      )}

      <dialog
        ref={dialogRef}
        className="modal"
        onClose={handleDialogClose}
        onCancel={(event) => {
          if (refundingId) event.preventDefault();
        }}
        aria-labelledby="refund-dialog-title"
      >
        <div className="modal-box max-w-sm">
          <h3 id="refund-dialog-title" className="font-bold text-lg">
            Mark as refunded?
          </h3>
          <div className="mt-3 rounded-md border border-warning/30 bg-warning/10 p-3 text-sm">
            <p className="mb-1 font-medium">Givebutter still required</p>
            <p className="text-base-content/80">
              Process the money refund in Givebutter when one is needed. This only marks the payment as refunded in
              WaffleCamp — it does not send money back to the payer.
            </p>
          </div>
          <div className="modal-action">
            <button type="button" className="btn btn-ghost" onClick={closeRefundModal} disabled={!!refundingId}>
              Cancel
            </button>
            <button type="button" className="btn btn-error" onClick={handleRefund} disabled={!!refundingId}>
              {refundingId ? <span className="loading loading-spinner loading-sm" /> : "Confirm refund"}
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit" disabled={!!refundingId}>
            close
          </button>
        </form>
      </dialog>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <input
          type="search"
          placeholder="Filter members or description..."
          aria-label="Filter transactions by member, email, or description"
          value={(table.getColumn("member")?.getFilterValue() as string) ?? ""}
          onChange={(event) => table.getColumn("member")?.setFilterValue(event.target.value)}
          className="input input-bordered sm:input-sm min-h-11 w-full max-w-sm touch-manipulation bg-base-200 sm:min-h-8"
        />

        <div className="flex min-h-11 w-full items-center gap-2 sm:min-h-0 sm:w-auto">
          <label htmlFor="transactions-status-filter" className="sr-only">
            Filter by payment status
          </label>
          <select
            id="transactions-status-filter"
            className="select select-bordered sm:select-sm min-h-11 w-full touch-manipulation bg-base-200 sm:min-h-8 lg:max-w-xs"
            value={(table.getColumn("status")?.getFilterValue() as string[])?.[0] ?? ""}
            onChange={(event) => {
              const value = event.target.value;
              table.getColumn("status")?.setFilterValue(value ? [value] : undefined);
            }}
          >
            <option value="">All Statuses</option>
            <option value="succeeded">Succeeded</option>
            <option value="pending">Pending</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
          </select>
        </div>
      </div>

      <div className="w-full min-w-0">
        <DataTable table={table} columns={columns} emptyCell="No transactions recorded yet" />
      </div>

      <DataTablePagination table={table} />
    </div>
  );
}
