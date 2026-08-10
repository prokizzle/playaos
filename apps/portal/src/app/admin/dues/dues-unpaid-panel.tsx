"use client";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { UnpaidMembers } from "@playa-os/portal-ui/admin/unpaid-members";

import type { UnpaidBaseMember, UnpaidRvMember } from "./dues-page.types";

interface DuesUnpaidPanelProps {
  unpaidBase: UnpaidBaseMember[];
  unpaidRv: UnpaidRvMember[];
  actions: {
    sendNudge: (userId: string) => Promise<Result<void>>;
    sendBulkNudge: (userIds: string[]) => Promise<Result<{ sent: number; failed: number }>>;
  };
}

export function DuesUnpaidPanel({ unpaidBase, unpaidRv, actions }: DuesUnpaidPanelProps) {
  return (
    <div className="space-y-6">
      <UnpaidMembers members={unpaidBase} actions={actions} />

      {unpaidRv.length > 0 && (
        <div className="card border border-warning/30 bg-warning/10">
          <div className="card-body">
            <h3 className="card-title text-base">Unpaid RV/Trailer Dues ({unpaidRv.length})</h3>
            <div className="overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Amperage</th>
                  </tr>
                </thead>
                <tbody>
                  {unpaidRv.map((member) => (
                    <tr key={member.userId}>
                      <td className="font-medium">{member.name}</td>
                      <td>{member.email ?? "No email on file"}</td>
                      <td>
                        <span className="badge badge-warning badge-sm">{member.rvAmperage ?? "?"} AMP</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
