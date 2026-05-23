"use client";

import Link from "next/link";

import { Calendar, ExternalLink, Users } from "lucide-react";

interface ShiftGapMember {
  user_id: string;
  name: string;
  email: string;
  phone: string | null;
  arrival_date: string;
  departure_date: string;
  days_attending: number;
}

interface ShiftGapMembersProps {
  members: ShiftGapMember[];
}

export function ShiftGapMembers({ members }: ShiftGapMembersProps) {
  if (members.length === 0) {
    return (
      <div className="card bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2 text-success">
            <Users className="h-5 w-5" />
            Everyone Has Shifts!
          </h2>
          <p className="text-base-content/60">All active members have been assigned at least one shift.</p>
        </div>
      </div>
    );
  }

  // Sort by days attending (people attending longer should have more shifts)
  const sortedMembers = [...members].sort((a, b) => b.days_attending - a.days_attending);

  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body">
        <h2 className="card-title flex items-center gap-2">
          <Users className="h-5 w-5 text-warning" />
          Members Without Shifts ({members.length})
        </h2>
        <p className="text-base-content/60 text-sm">Active members who haven&apos;t been assigned any shifts yet.</p>

        <div className="mt-4 overflow-x-auto">
          <table className="table-sm table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Contact</th>
                <th>Dates</th>
                <th>Days</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sortedMembers.map((member) => (
                <tr key={member.user_id}>
                  <td className="font-medium">{member.name}</td>
                  <td>
                    <a href={`mailto:${member.email}`} className="link link-primary text-sm">
                      {member.email}
                    </a>
                  </td>
                  <td className="text-sm">
                    <div className="flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {new Date(member.arrival_date).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                      })}
                      {" \u2192 "}
                      {new Date(member.departure_date).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                      })}
                    </div>
                  </td>
                  <td>
                    <span className={`badge badge-sm ${member.days_attending > 5 ? "badge-warning" : "badge-ghost"}`}>
                      {member.days_attending} days
                    </span>
                  </td>
                  <td>
                    <Link
                      href={`/admin/members?search=${encodeURIComponent(member.email)}`}
                      className="btn btn-xs btn-ghost"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
