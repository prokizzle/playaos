"use client";

import { useState } from "react";

import Link from "next/link";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { ExternalLink, Mail, Users } from "lucide-react";

export interface UnpaidMember {
  user_id: string;
  name: string;
  email: string;
  member_status: string;
  total_paid: number;
  balance: number;
}

export interface UnpaidMembersActions {
  sendNudge: (userId: string) => Promise<Result<void>>;
  sendBulkNudge: (userIds: string[]) => Promise<Result<{ sent: number; failed: number }>>;
}

interface UnpaidMembersProps {
  members: UnpaidMember[];
  actions: UnpaidMembersActions;
}

export function UnpaidMembers({ members, actions }: UnpaidMembersProps) {
  const [nudgedIds, setNudgedIds] = useState<Set<string>>(new Set());
  const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set());
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkResult, setBulkResult] = useState<{ sent: number; failed: number } | null>(null);

  if (members.length === 0) {
    return (
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2 text-success">
            <Users className="h-5 w-5" />
            All Dues Paid!
          </h2>
          <p className="text-base-content/60">Every member has paid their base dues.</p>
        </div>
      </div>
    );
  }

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
    const ids = members.map((m) => m.user_id);
    const result = await actions.sendBulkNudge(ids);
    setBulkLoading(false);
    if (result.success) {
      setBulkResult(result.data);
      setNudgedIds(new Set(ids));
    }
  }

  return (
    <div className="card border border-warning/30 bg-warning/10">
      <div className="card-body">
        <h2 className="card-title flex items-center gap-2">
          <Users className="h-5 w-5 text-warning" />
          Unpaid Base Dues ({members.length})
        </h2>
        <p className="text-base-content/60 text-sm">Members who haven&apos;t paid their base dues yet.</p>

        <div className="mt-4 max-h-96 overflow-auto">
          <table className="table-sm table">
            <thead className="sticky top-0 bg-warning/10">
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Status</th>
                <th className="text-right">Total Paid</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.user_id}>
                  <td className="font-medium">{member.name}</td>
                  <td>
                    <a href={`mailto:${member.email}`} className="link link-primary text-sm">
                      {member.email}
                    </a>
                  </td>
                  <td>
                    <span className="badge badge-warning badge-sm">{member.member_status}</span>
                  </td>
                  <td className="text-right font-medium">${member.total_paid.toLocaleString()}</td>
                  <td>
                    <div className="flex gap-1">
                      <Button
                        type="button"
                        size="xs"
                        variant={nudgedIds.has(member.user_id) ? "success" : "primary"}
                        className="gap-1"
                        disabled={loadingIds.has(member.user_id) || nudgedIds.has(member.user_id)}
                        onClick={() => handleNudge(member.user_id)}
                      >
                        {loadingIds.has(member.user_id) ? (
                          <span className="loading loading-spinner loading-xs" />
                        ) : (
                          <Mail className="h-3 w-3" />
                        )}
                        {nudgedIds.has(member.user_id) ? "Sent" : "Nudge"}
                      </Button>
                      <Button asChild variant="ghost" size="xs">
                        <Link
                          href={`/admin/members?search=${encodeURIComponent(member.email)}`}
                          aria-label={`Open ${member.name || member.email} in admin members`}
                        >
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 border-t pt-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-2"
            disabled={bulkLoading || bulkResult !== null}
            onClick={handleBulkNudge}
          >
            {bulkLoading ? <span className="loading loading-spinner loading-sm" /> : <Mail className="h-4 w-4" />}
            {bulkResult
              ? `Sent ${bulkResult.sent} reminder${bulkResult.sent !== 1 ? "s" : ""}${bulkResult.failed > 0 ? ` (${bulkResult.failed} failed)` : ""}`
              : `Send Bulk Reminder to All (${members.length})`}
          </Button>
        </div>
      </div>
    </div>
  );
}
