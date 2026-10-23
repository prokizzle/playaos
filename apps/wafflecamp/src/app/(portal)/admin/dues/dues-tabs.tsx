"use client";

import { useMemo, useState } from "react";

import Link from "next/link";

import { ExternalLink, Mail } from "lucide-react";

import { getStatusLabel } from "@/app/(portal)/admin/members/member-badges";
import type { Result } from "@/lib/errors/result";

interface DuesMember {
  user_id: string;
  name: string;
  email: string | null;
  member_status: string;
  has_paid_base_dues: boolean;
  has_paid_rv_dues: boolean;
  rv_type: string | null;
  total_paid: number;
  total_donations: number;
  owns_rv_shelter: boolean;
  rv_amperage: number | null;
  attendance_response: string | null; // NEW
}

interface DuesTabsActions {
  sendNudge: (userId: string) => Promise<Result<void>>;
  sendBulkNudge: (userIds: string[]) => Promise<Result<{ sent: number; failed: number }>>;
}

interface DuesTabsProps {
  members: DuesMember[];
  actions: DuesTabsActions;
}

type Tab = "unpaid" | "paid" | "rv" | "donations";

function filterBySearch(members: DuesMember[], search: string): DuesMember[] {
  if (!search) return members;
  const q = search.toLowerCase();
  return members.filter((m) => m.name.toLowerCase().includes(q) || (m.email ?? "").toLowerCase().includes(q));
}

export function DuesTabs({ members, actions }: DuesTabsProps) {
  const [activeTab, setActiveTab] = useState<Tab>("unpaid");
  const [search, setSearch] = useState("");
  const [attendingOnly, setAttendingOnly] = useState(true);

  // Nudge state
  const [nudgedIds, setNudgedIds] = useState<Set<string>>(new Set());
  const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set());
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkResult, setBulkResult] = useState<{ sent: number; failed: number } | null>(null);

  // Pre-compute tab data
  const unpaidBase = useMemo(() => {
    const unpaid = members.filter((m) => !m.has_paid_base_dues);
    return attendingOnly ? unpaid.filter((m) => m.attendance_response === "attending") : unpaid;
  }, [members, attendingOnly]);
  const paidBase = useMemo(() => members.filter((m) => m.has_paid_base_dues), [members]);
  const rvMembers = useMemo(
    () => members.filter((m) => m.has_paid_rv_dues || (m.owns_rv_shelter && !m.has_paid_rv_dues)),
    [members],
  );
  const donors = useMemo(() => members.filter((m) => m.total_donations > 0), [members]);

  // Apply search to active tab
  const filtered = useMemo(() => {
    const source =
      activeTab === "unpaid" ? unpaidBase : activeTab === "paid" ? paidBase : activeTab === "rv" ? rvMembers : donors;
    return filterBySearch(source, search);
  }, [activeTab, unpaidBase, paidBase, rvMembers, donors, search]);

  async function handleNudge(userId: string) {
    setLoadingIds((prev) => new Set(prev).add(userId));
    const result = await actions.sendNudge(userId);
    setLoadingIds((prev) => {
      const next = new Set(prev);
      next.delete(userId);
      return next;
    });
    if (result.success) {
      setNudgedIds((prev) => new Set(prev).add(userId));
    }
  }

  async function handleBulkNudge() {
    setBulkLoading(true);
    setBulkResult(null);
    const ids = unpaidBase.map((m) => m.user_id);
    const result = await actions.sendBulkNudge(ids);
    setBulkLoading(false);
    if (result.success) {
      setBulkResult(result.data);
      if (result.data.failed === 0) {
        setNudgedIds(new Set(ids));
      }
    }
  }

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "unpaid", label: "Unpaid", count: unpaidBase.length },
    { key: "paid", label: "Paid", count: paidBase.length },
    { key: "rv", label: "RV/Trailer", count: rvMembers.length },
    { key: "donations", label: "Donations", count: donors.length },
  ];

  return (
    <div className="card bg-base-100 shadow">
      {/* Tabs + Search */}
      <div className="card-body border-base-300 border-b pb-0">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div role="tablist" className="tabs tabs-bordered">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                aria-controls={`tabpanel-${tab.key}`}
                className={`tab gap-1.5 ${activeTab === tab.key ? "tab-active" : ""}`}
                onClick={() => {
                  setActiveTab(tab.key);
                  setSearch("");
                }}
              >
                {tab.label}
                <span className="badge badge-sm">{tab.count}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3 pb-3">
            {activeTab === "unpaid" && (
              <label className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  className="toggle toggle-sm toggle-primary"
                  checked={attendingOnly}
                  onChange={(e) => setAttendingOnly(e.target.checked)}
                />
                <span className="text-base-content/60 text-xs">Attending only</span>
              </label>
            )}
            <input
              type="text"
              placeholder="Search name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input input-bordered input-sm w-full bg-base-200 sm:w-48"
            />
          </div>
        </div>
      </div>

      {/* Tab Content */}
      <div className="card-body" role="tabpanel" id={`tabpanel-${activeTab}`}>
        {filtered.length === 0 ? (
          <p className="py-4 text-center text-base-content/60">
            {search ? "No members match your search." : "No members in this category."}
          </p>
        ) : activeTab === "unpaid" ? (
          <UnpaidTab
            members={filtered}
            nudgedIds={nudgedIds}
            loadingIds={loadingIds}
            onNudge={handleNudge}
            bulkLoading={bulkLoading}
            bulkResult={bulkResult}
            onBulkNudge={handleBulkNudge}
            totalUnpaid={unpaidBase.length}
          />
        ) : activeTab === "paid" ? (
          <PaidTab members={filtered} />
        ) : activeTab === "rv" ? (
          <RvTab members={filtered} />
        ) : (
          <DonationsTab members={filtered} />
        )}
      </div>
    </div>
  );
}

/* ─── Tab Panels ─── */

function UnpaidTab({
  members,
  nudgedIds,
  loadingIds,
  onNudge,
  bulkLoading,
  bulkResult,
  onBulkNudge,
  totalUnpaid,
}: {
  members: DuesMember[];
  nudgedIds: Set<string>;
  loadingIds: Set<string>;
  onNudge: (id: string) => Promise<void>;
  bulkLoading: boolean;
  bulkResult: { sent: number; failed: number } | null;
  onBulkNudge: () => Promise<void>;
  totalUnpaid: number;
}) {
  return (
    <>
      <div className="max-h-96 overflow-auto">
        <table className="table-sm table">
          <thead className="sticky top-0 bg-base-100">
            <tr>
              <th>Name</th>
              <th className="hidden sm:table-cell">Email</th>
              <th>Status</th>
              <th className="text-right">Paid</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.user_id}>
                <MemberNameCell name={m.name} email={m.email} />
                <td className="hidden sm:table-cell">
                  {m.email ? (
                    <a href={`mailto:${m.email}`} className="link link-primary text-sm">
                      {m.email}
                    </a>
                  ) : (
                    <span className="text-base-content/40 text-sm italic">No email</span>
                  )}
                </td>
                <td>
                  <span className="badge badge-warning badge-sm">{getStatusLabel(m.member_status)}</span>
                </td>
                <td className="text-right font-medium">${m.total_paid.toLocaleString()}</td>
                <td>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      className={`btn btn-xs gap-1 ${nudgedIds.has(m.user_id) ? "btn-success" : "btn-primary"}`}
                      disabled={loadingIds.has(m.user_id) || nudgedIds.has(m.user_id) || !m.email}
                      onClick={() => onNudge(m.user_id)}
                    >
                      {loadingIds.has(m.user_id) ? (
                        <span className="loading loading-spinner loading-xs" />
                      ) : (
                        <Mail className="h-3 w-3" />
                      )}
                      {nudgedIds.has(m.user_id) ? "Sent" : "Nudge"}
                    </button>
                    {m.email && (
                      <Link
                        href={`/admin/members?search=${encodeURIComponent(m.email)}`}
                        className="btn btn-ghost btn-xs"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 border-t pt-4">
        <button
          type="button"
          className="btn btn-outline btn-sm gap-2"
          disabled={bulkLoading || bulkResult !== null}
          onClick={onBulkNudge}
        >
          {bulkLoading ? <span className="loading loading-spinner loading-sm" /> : <Mail className="h-4 w-4" />}
          {bulkResult
            ? `Sent ${bulkResult.sent} reminder${bulkResult.sent !== 1 ? "s" : ""}${bulkResult.failed > 0 ? ` (${bulkResult.failed} failed)` : ""}`
            : `Send Bulk Reminder to All (${totalUnpaid})`}
        </button>
      </div>
    </>
  );
}

function MemberNameCell({ name, email }: { name: string; email: string | null }) {
  return (
    <td>
      <div className="font-medium">{name}</div>
      {email ? (
        <div className="text-base-content/50 text-xs sm:hidden">{email}</div>
      ) : (
        <div className="text-base-content/40 text-xs italic sm:hidden">No email</div>
      )}
    </td>
  );
}

function DesktopEmailCell({ email }: { email: string | null }) {
  return (
    <td className="hidden sm:table-cell">
      {email ? email : <span className="text-base-content/40 text-sm italic">No email</span>}
    </td>
  );
}

function PaidTab({ members }: { members: DuesMember[] }) {
  return (
    <div className="max-h-96 overflow-auto">
      <table className="table-sm table">
        <thead className="sticky top-0 bg-base-100">
          <tr>
            <th>Name</th>
            <th className="hidden sm:table-cell">Email</th>
            <th>RV Add-on</th>
            <th className="text-right">Total Paid</th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.user_id}>
              <MemberNameCell name={m.name} email={m.email} />
              <DesktopEmailCell email={m.email} />
              <td>
                {m.has_paid_rv_dues ? (
                  <span className="badge badge-info badge-sm">{m.rv_type?.replace(/_/g, " ") || "RV/Trailer"}</span>
                ) : (
                  <span className="text-base-content/40">—</span>
                )}
              </td>
              <td className="text-right font-medium text-success">${m.total_paid.toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RvTab({ members }: { members: DuesMember[] }) {
  return (
    <div className="max-h-96 overflow-auto">
      <table className="table-sm table">
        <thead className="sticky top-0 bg-base-100">
          <tr>
            <th>Name</th>
            <th className="hidden sm:table-cell">Email</th>
            <th>Amperage</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.user_id}>
              <MemberNameCell name={m.name} email={m.email} />
              <DesktopEmailCell email={m.email} />
              <td>
                <span className={`badge badge-sm ${m.rv_type === "rv_50amp" ? "badge-warning" : "badge-info"}`}>
                  {m.rv_amperage ?? "?"} AMP
                </span>
              </td>
              <td>
                {m.has_paid_rv_dues ? (
                  <span className="badge badge-success badge-sm">Paid</span>
                ) : (
                  <span className="badge badge-warning badge-sm">Unpaid</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DonationsTab({ members }: { members: DuesMember[] }) {
  const total = members.reduce((sum, m) => sum + m.total_donations, 0);

  return (
    <>
      <div className="mb-3 text-base-content/60 text-sm">
        Total donations: <span className="font-medium text-success">${total.toLocaleString()}</span>
      </div>
      <div className="max-h-96 overflow-auto">
        <table className="table-sm table">
          <thead className="sticky top-0 bg-base-100">
            <tr>
              <th>Name</th>
              <th className="hidden sm:table-cell">Email</th>
              <th className="text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.user_id}>
                <MemberNameCell name={m.name} email={m.email} />
                <DesktopEmailCell email={m.email} />
                <td className="text-right font-medium text-success">${m.total_donations.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
