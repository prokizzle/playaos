// app/admin/dues/page.tsx
import { PageHeader } from "@playaos/ui";

import { listMembers } from "@/lib/playaos/members";
import { CreateDuesForm } from "./_components/CreateDuesForm";

export const dynamic = "force-dynamic";

export default async function DuesPage() {
  const members = await listMembers();

  const allDues = members.flatMap((m) => (m.dues ? [{ member: m, dues: m.dues }] : []));
  const withDues = members.filter((m) => m.dues);
  const withoutDues = members.filter((m) => !m.dues);

  const totalOwed = allDues.reduce((sum, d) => {
    const bal = Number(d.dues.balance ?? d.dues.amountOwed ?? 0);
    return sum + (Number.isFinite(bal) && bal > 0 ? bal : 0);
  }, 0);
  const totalPaid = allDues.reduce((sum, d) => {
    const paid = Number(d.dues.amountPaid ?? 0);
    return sum + (Number.isFinite(paid) ? paid : 0);
  }, 0);

  return (
    <div>
      <PageHeader title="Dues" className="mb-6" titleClassName="font-bold text-2xl text-court" />

      {/* Summary stats */}
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Members with dues" value={withDues.length} />
        <Stat label="Outstanding" value={`$${totalOwed}`} tone="warn" />
        <Stat label="Collected" value={`$${totalPaid}`} tone="good" />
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
                const d = m.dues!;
                const owed = Number(d.amountOwed ?? 0);
                const paid = Number(d.amountPaid ?? 0);
                const bal = Number(d.balance ?? d.amountOwed ?? 0);
                const displayName =
                  m.name ??
                  [m.firstName, m.lastName].filter(Boolean).join(" ").trim();
                return (
                  <tr key={m.id} className="border-b border-court/10 last:border-0">
                    <td className="font-medium text-sm text-court">{displayName || "—"}</td>
                    <td className="text-sm">
                      <span className={`badge badge-xs ${bal > 0 ? "badge-warning" : "badge-success"}`}>
                        {d.paymentStatus ?? (bal > 0 ? "outstanding" : "paid")}
                      </span>
                    </td>
                    <td className="text-right text-sm text-court/70">${owed}</td>
                    <td className="text-right text-sm text-court/70">${paid}</td>
                    <td className={`text-right text-sm font-medium ${bal > 0 ? "text-sunset" : "text-green-700"}`}>
                      ${bal}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create dues record */}
      <div className="card border border-court/15 bg-white">
        <div className="card-body">
          <h2 className="card-title text-base">Create dues record</h2>
          <CreateDuesForm members={withoutDues} />
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, tone = "default" }: { label: string; value: string | number; tone?: "default" | "good" | "warn" }) {
  const color = tone === "good" ? "text-green-700" : tone === "warn" ? "text-amber-700" : "text-court";
  return (
    <div className="rounded-lg border border-court/15 bg-white p-4 text-center">
      <div className={`font-bold text-xl ${color}`}>{value}</div>
      <div className="text-court/40 text-xs">{label}</div>
    </div>
  );
}
