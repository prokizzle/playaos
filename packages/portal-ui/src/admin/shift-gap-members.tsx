"use client";

import Link from "next/link";

import { Card } from "@playaos/ui-kit";
import { Calendar, ExternalLink, Users } from "lucide-react";

interface ShiftGapMember {
  user_id: string;
  name: string;
  email: string | null;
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
      <Card
        title={
          <>
            <Users className="h-5 w-5" />
            Everyone Has Shifts!
          </>
        }
        titleClassName="flex items-center gap-2 text-success"
        subtitle="All active members have been assigned at least one shift."
        className="shadow-sm"
      />
    );
  }

  // Sort by days attending (people attending longer should have more shifts)
  const sortedMembers = [...members].sort((a, b) => b.days_attending - a.days_attending);

  return (
    <Card
      title={
        <>
          <Users className="h-5 w-5 text-warning" />
          Members Without Shifts ({members.length})
        </>
      }
      titleClassName="flex items-center gap-2"
      subtitle="Active members who haven&apos;t been assigned any shifts yet."
      className="shadow-sm"
    >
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
                  <a
                    href={member.email ? `mailto:${member.email}` : undefined}
                    className={member.email ? "link link-primary text-sm" : "text-base-content/50 text-sm"}
                  >
                    {member.email ?? "No email on file"}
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
                    href={`/admin/members?search=${encodeURIComponent(member.email ?? "")}`}
                    className="btn btn-xs btn-ghost"
                    aria-label="View member"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
