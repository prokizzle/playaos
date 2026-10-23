"use client";

import { type KeyboardEvent, useRef, useState } from "react";

import type { DuesTypePayor } from "@/app/(portal)/admin/dues/actions";
import { logError } from "@/lib/errors/logger";
import type { Result } from "@/lib/errors/result";

import { DuesTypeModal } from "./dues-type-modal";

interface DuesSummaryRow {
  dues_type: string | null;
  display_name: string | null;
  tier_price: number | null;
  member_count: number | null;
  total_collected: number | null;
  payment_count: number | null;
}

export interface DuesSummaryTableActions {
  fetchPayors: (duesType: string, year: number) => Promise<Result<DuesTypePayor[]>>;
}

interface DuesSummaryTableProps {
  summary: DuesSummaryRow[];
  year: number;
  actions: DuesSummaryTableActions;
}

interface ModalState {
  duesType: string;
  displayName: string;
  totalCollected: number;
  payors: DuesTypePayor[];
}

export function DuesSummaryTable({ summary, year, actions }: DuesSummaryTableProps) {
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);
  // Track latest request to ignore stale responses from concurrent clicks
  const latestRequestRef = useRef<string | null>(null);

  async function handleRowClick(row: DuesSummaryRow) {
    if (!row.dues_type) return;
    const requestId = `${row.dues_type}-${Date.now()}`;
    latestRequestRef.current = requestId;
    setLoading(row.dues_type);
    setError(null);
    try {
      const result = await actions.fetchPayors(row.dues_type, year);
      if (latestRequestRef.current !== requestId) return;
      if (!result.success) throw new Error(result.error);
      setModal({
        duesType: row.dues_type,
        displayName: row.display_name ?? row.dues_type.replace(/_/g, " "),
        totalCollected: row.total_collected ?? 0,
        payors: result.data,
      });
    } catch (err) {
      if (latestRequestRef.current !== requestId) return;
      logError(err, { action: "DuesSummaryTable.handleRowClick", extra: { duesType: row.dues_type } });
      setError("Failed to load payment details. Please try again.");
    } finally {
      if (latestRequestRef.current === requestId) {
        setLoading(null);
      }
    }
  }

  function handleRowKeyDown(e: KeyboardEvent<HTMLTableRowElement>, row: DuesSummaryRow) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleRowClick(row);
    }
  }

  return (
    <>
      {error && (
        <div className="alert alert-error mb-3 py-2 text-sm">
          <span>{error}</span>
          <button type="button" className="btn btn-ghost btn-xs" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>Type</th>
              <th className="text-right">Tier Price</th>
              <th className="text-right">Members</th>
              <th className="text-right">Payments</th>
              <th className="text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {summary.map((row, index) => {
              const isInteractive = Boolean(row.dues_type);
              const label = row.display_name ?? row.dues_type ?? "Unknown";
              return (
                <tr
                  key={row.dues_type ?? `row-${index}`}
                  className={
                    isInteractive
                      ? "hover cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-[-2px]"
                      : ""
                  }
                  tabIndex={isInteractive ? 0 : -1}
                  onClick={isInteractive ? () => handleRowClick(row) : undefined}
                  onKeyDown={isInteractive ? (e) => handleRowKeyDown(e, row) : undefined}
                  aria-label={isInteractive ? `View who paid ${label}` : undefined}
                  title={isInteractive ? `View who paid ${label}` : undefined}
                >
                  <td className="font-medium">
                    {row.display_name ?? row.dues_type?.replace(/_/g, " ") ?? "Unknown"}
                    {loading !== null && loading === row.dues_type && (
                      <span className="loading loading-spinner loading-xs ml-2" />
                    )}
                  </td>
                  <td className="text-right">{row.tier_price ? `$${row.tier_price.toLocaleString()}` : "—"}</td>
                  <td className="text-right">{row.member_count}</td>
                  <td className="text-right">{row.payment_count}</td>
                  <td className="text-right font-medium">${(row.total_collected ?? 0).toLocaleString()}</td>
                </tr>
              );
            })}
            {summary.length === 0 && (
              <tr>
                <td colSpan={5} className="text-center text-base-content/60">
                  No dues payments recorded yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {modal && (
        <DuesTypeModal
          displayName={modal.displayName}
          totalCollected={modal.totalCollected}
          payors={modal.payors}
          onClose={() => setModal(null)}
        />
      )}
    </>
  );
}
