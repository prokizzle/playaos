"use client";

import { useRef, useState } from "react";

import { Card } from "@playaos/ui-kit";

import type { DuesSummaryRow, DuesTypeMember } from "./dues-page.types";

interface RevenueByTypeProps {
  summary: DuesSummaryRow[];
  membersByDuesType: Record<string, DuesTypeMember[]>;
}

export function RevenueByType({ summary, membersByDuesType }: RevenueByTypeProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [activeType, setActiveType] = useState<DuesSummaryRow | null>(null);

  const openDetail = (row: DuesSummaryRow) => {
    setActiveType(row);
    dialogRef.current?.showModal();
  };

  const handleDialogClose = () => {
    setActiveType(null);
  };

  const closeDetail = () => {
    dialogRef.current?.close();
  };

  const detailMembers = activeType?.duesType ? (membersByDuesType[activeType.duesType] ?? []) : [];
  const title = activeType?.displayName || activeType?.duesType?.replace(/_/g, " ") || "Dues type";

  return (
    <>
      <Card title="Revenue by Dues Type" noPadding>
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
              {summary.map((row) => (
                <tr
                  key={row.duesType}
                  className="cursor-pointer hover:bg-base-200"
                  onClick={() => openDetail(row)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      openDetail(row);
                    }
                  }}
                  tabIndex={0}
                  aria-label={`View members for ${row.displayName || row.duesType || "dues type"}`}
                >
                  <td>{row.displayName || row.duesType?.replace(/_/g, " ") || "Unknown"}</td>
                  <td className="text-right">{row.tierPrice ? `$${Number(row.tierPrice).toLocaleString()}` : "—"}</td>
                  <td className="text-right">{row.memberCount}</td>
                  <td className="text-right">{row.paymentCount}</td>
                  <td className="text-right font-medium">${Number(row.totalCollected ?? 0).toLocaleString()}</td>
                </tr>
              ))}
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
      </Card>

      <dialog ref={dialogRef} className="modal" onClose={handleDialogClose}>
        <div className="modal-box max-w-2xl">
          <h3 className="font-bold text-lg">{title}</h3>
          <p className="py-2 text-base-content/60 text-sm">
            {detailMembers.length} member{detailMembers.length === 1 ? "" : "s"}
            {activeType?.totalCollected != null
              ? ` · $${Number(activeType.totalCollected).toLocaleString()} collected`
              : ""}
          </p>
          {detailMembers.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th className="text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {detailMembers.map((member) => (
                    <tr key={member.userId}>
                      <td className="font-medium">{member.name}</td>
                      <td>{member.email ?? "No email on file"}</td>
                      <td className="text-right">
                        $
                        {member.total.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-base-content/60">No members recorded for this dues type.</p>
          )}
          <div className="modal-action">
            <button type="button" className="btn" onClick={closeDetail}>
              Close
            </button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
