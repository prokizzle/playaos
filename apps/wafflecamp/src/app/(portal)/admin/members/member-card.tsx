import Link from "next/link";

import { MemberActions, type MemberActionsCallbacks } from "./member-actions";
import { getStatusLabel, roleColors, statusColors, toActionProps } from "./member-badges";
import type { MemberRow } from "./use-members-query";

interface MemberCardProps {
  member: MemberRow;
  roles: string[];
  statuses: string[];
  currentUserIsSuperAdmin: boolean;
  actions: MemberActionsCallbacks;
}

export function MemberCard({ member, roles, statuses, currentUserIsSuperAdmin, actions }: MemberCardProps) {
  const role = member.role ?? "applicant";
  const status = member.status ?? "pending";

  return (
    <div className="card overflow-visible bg-base-100 shadow-sm">
      <div className="card-body px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <Link href={`/admin/members/${member.id}`} className="link link-hover font-medium text-sm leading-tight">
              {member.name}
            </Link>
            <p className="truncate text-base-content/50 text-xs">{member.email}</p>
          </div>
          <MemberActions
            member={toActionProps(member)}
            roles={roles}
            statuses={statuses}
            currentUserIsSuperAdmin={currentUserIsSuperAdmin}
            actions={actions}
          />
        </div>
        <div className="flex gap-1.5">
          <span className={`badge badge-sm ${roleColors[role] || "badge-ghost"}`}>{role}</span>
          <span className={`badge badge-sm ${statusColors[status] || "badge-ghost"}`}>{getStatusLabel(status)}</span>
        </div>
      </div>
    </div>
  );
}
