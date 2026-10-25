"use client";

import type { AdminPaymentsPage } from "@playaos/api-client";
import { useState } from "react";
import type { EnrichedMember } from "@/lib/playaos/members";
import { CreateDuesForm } from "./CreateDuesForm";

export function AdminDuesPanel(props: {
  initialMembers: EnrichedMember[];
  initialPayers: AdminPaymentsPage["membersForPayment"];
  subjectKey: string;
}) {
  return <DuesSnapshot key={props.subjectKey} {...props} />;
}

function DuesSnapshot({
  initialMembers,
  initialPayers,
  subjectKey,
}: {
  initialMembers: EnrichedMember[];
  initialPayers: AdminPaymentsPage["membersForPayment"];
  subjectKey: string;
}) {
  const [members, setMembers] = useState(initialMembers);
  const [payers, setPayers] = useState(initialPayers);
  const allDues = members.flatMap((m) => (m.dues ? [{ member: m, dues: m.dues }] : []));
  const withDues = members.filter((m) => m.dues);

  const totalOwed =
    members.some((member) => !member.dues) ||
    allDues.some(
      ({ dues }) => dues.balance === null || dues.balance.trim() === "" || !Number.isFinite(Number(dues.balance)),
    )
      ? null
      : allDues.reduce((sum, d) => {
          const bal = Number(d.dues.balance);
          return sum + (Number.isFinite(bal) && bal !== null && bal > 0 ? bal : 0);
        }, 0);
  const totalPaid =
    members.some((member) => !member.dues) ||
    allDues.some(
      ({ dues }) =>
        dues.amountPaid === null || dues.amountPaid.trim() === "" || !Number.isFinite(Number(dues.amountPaid)),
    )
      ? null
      : allDues.reduce((sum, d) => {
          const paid = Number(d.dues.amountPaid ?? 0);
          return sum + (Number.isFinite(paid) ? paid : 0);
        }, 0);

  return (
    <div>
      {/* Summary stats */}
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Members with dues" value={withDues.length} />
        <Stat label="Outstanding" value={totalOwed === null ? "Unavailable" : `$${totalOwed}`} tone="warn" />
        <Stat label="Collected" value={totalPaid === null ? "Unavailable" : `$${totalPaid}`} tone="good" />
      </div>

      {/* Members with dues */}
      {withDues.length > 0 && (
        <div className="mb-6 overflow-x-auto rounded-lg border border-court/15 bg-white">
          <table className="table table-sm w-full">
            <thead>
              <tr className="border-b border-court/15 bg-court/5">
                <th className="text-left text-court/50 text-xs font-medium">Member</th>
                <th className="text-left text-court/50 text-xs font-medium">Status</th>
                <th className="text-right text-court/50 text-xs font-medium">Owed</th>
                <th className="text-right text-court/50 text-xs font-medium">Paid</th>
                <th className="text-right text-court/50 text-xs font-medium">Balance</th>
              </tr>
            </thead>
            <tbody>
              {withDues.map((m) => {
                const d = m.dues;
                if (!d) return null;
                const owed = d.amountOwed;
                const paid = d.amountPaid;
                const bal = d.balance === null ? null : Number(d.balance);
                const displayName = m.name ?? [m.firstName, m.lastName].filter(Boolean).join(" ").trim();
                return (
                  <tr key={m.id} className="border-b border-court/10 last:border-0">
                    <td className="font-medium text-sm text-court">{displayName || "—"}</td>
                    <td className="text-sm">
                      <span
                        className={`badge badge-xs ${bal === null ? "badge-ghost" : bal > 0 ? "badge-warning" : "badge-success"}`}
                      >
                        {d.paymentStatus ?? "unknown"}
                      </span>
                    </td>
                    <td className="text-right text-sm text-court/70">{owed === null ? "Unavailable" : `$${owed}`}</td>
                    <td className="text-right text-sm text-court/70">{paid === null ? "Unavailable" : `$${paid}`}</td>
                    <td
                      className={`text-right text-sm font-medium ${bal !== null && bal > 0 ? "text-sunset" : "text-green-700"}`}
                    >
                      {bal === null ? "Unavailable" : `$${bal}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Record manual payment */}
      <div className="card border border-court/15 bg-white">
        <div className="card-body">
          <h2 className="card-title text-base">Record manual payment</h2>
          <CreateDuesForm
            key={subjectKey}
            subjectKey={subjectKey}
            members={payers}
            onCanonicalRead={(members, payers) => {
              setMembers(members);
              setPayers(payers);
            }}
          />
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string | number;
  tone?: "default" | "good" | "warn";
}) {
  const color = tone === "good" ? "text-green-700" : tone === "warn" ? "text-amber-700" : "text-court";
  return (
    <div className="rounded-lg border border-court/15 bg-white p-4 text-center">
      <div className={`font-bold text-xl ${color}`}>{value}</div>
      <div className="text-court/40 text-xs">{label}</div>
    </div>
  );
}
