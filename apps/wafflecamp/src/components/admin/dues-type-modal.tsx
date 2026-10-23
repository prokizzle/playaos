"use client";

import { useEffect } from "react";

import Link from "next/link";

import { X } from "lucide-react";

import type { DuesTypePayor } from "@/app/(portal)/admin/dues/actions";
import { EmptyState } from "@/components/empty-state";

interface DuesTypeModalProps {
  displayName: string;
  totalCollected: number;
  payors: DuesTypePayor[];
  onClose: () => void;
}

export function DuesTypeModal({ displayName, totalCollected, payors, onClose }: DuesTypeModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <dialog open className="modal modal-open">
      <div className="modal-box max-w-2xl">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h3 className="font-bold text-lg">{displayName}</h3>
            <p className="text-base-content/60 text-sm">
              {payors.length} {payors.length === 1 ? "member" : "members"} &middot; ${totalCollected.toLocaleString()}{" "}
              collected
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm btn-square" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        {payors.length === 0 ? (
          <EmptyState
            emoji="💰"
            title="No payments recorded yet"
            description="Payments appear here when members pay via Givebutter."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-sm table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th className="text-right">Amount</th>
                  <th className="text-right">Date</th>
                </tr>
              </thead>
              <tbody>
                {payors.map((payor) => (
                  <tr key={payor.id} className="hover">
                    <td>
                      <Link
                        href={`/admin/members/${payor.user_id}`}
                        className="link link-hover font-medium"
                        onClick={onClose}
                      >
                        {payor.name}
                      </Link>
                    </td>
                    <td className="text-base-content/70">{payor.email ?? "—"}</td>
                    <td className="text-right font-medium">${payor.amount.toLocaleString()}</td>
                    <td className="text-right text-base-content/60">
                      {payor.paid_at ? new Date(payor.paid_at).toLocaleDateString() : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="modal-action">
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
      <button type="button" className="modal-backdrop bg-base-content/20" onClick={onClose} aria-label="Close modal" />
    </dialog>
  );
}
