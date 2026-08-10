"use client";

import type { DonorMember, PaidBaseMember, RvMember } from "./dues-page.types";

interface DuesPaidPanelProps {
  paidBase: PaidBaseMember[];
  donors: DonorMember[];
  rvMembers: RvMember[];
  donationCollected: number;
}

export function DuesPaidPanel({ paidBase, donors, rvMembers, donationCollected }: DuesPaidPanelProps) {
  return (
    <div className="space-y-6">
      <div className="card border border-success/30 bg-success/10">
        <div className="card-body">
          <h3 className="card-title text-base">Paid Base Dues ({paidBase.length})</h3>
          {paidBase.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>RV/Trailer Add-on</th>
                    <th className="text-right">Total Paid</th>
                  </tr>
                </thead>
                <tbody>
                  {paidBase.map((member) => (
                    <tr key={member.userId}>
                      <td className="font-medium">{member.name}</td>
                      <td>{member.email ?? "No email on file"}</td>
                      <td>
                        {member.hasPaidRvDues ? (
                          <span className="badge badge-info badge-sm">
                            {member.rvType?.replace(/_/g, " ") || "RV/Trailer"}
                          </span>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="text-right font-medium text-success">${member.totalPaid.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-base-content/60">No base dues payments yet</p>
          )}
        </div>
      </div>

      {donors.length > 0 && (
        <div className="card border border-success/30 bg-success/10">
          <div className="card-body">
            <h3 className="card-title text-base">
              Donations ({donors.length}) — ${donationCollected.toLocaleString()}
            </h3>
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
                  {donors.map((member) => (
                    <tr key={member.userId}>
                      <td className="font-medium">{member.name}</td>
                      <td>{member.email ?? "No email on file"}</td>
                      <td className="text-right font-medium text-success">${member.totalDonations.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <div className="card border border-info/30 bg-info/10">
        <div className="card-body">
          <h3 className="card-title text-base">RV/Trailer Add-ons ({rvMembers.length})</h3>
          {rvMembers.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="table-sm table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Type</th>
                  </tr>
                </thead>
                <tbody>
                  {rvMembers.map((member) => (
                    <tr key={member.userId}>
                      <td className="font-medium">{member.name}</td>
                      <td>{member.email ?? "No email on file"}</td>
                      <td>
                        <span
                          className={`badge badge-sm ${member.rvType === "rv_50amp" ? "badge-warning" : "badge-info"}`}
                        >
                          {member.rvType === "rv_50amp" ? "50 AMP" : "30 AMP"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-base-content/60">No RV/Trailer add-ons yet</p>
          )}
        </div>
      </div>
    </div>
  );
}
