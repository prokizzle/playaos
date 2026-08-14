import Link from "next/link";

import { MemberActions } from "./member-actions";
import { RoleBadge, StatusBadge } from "./member-status";
import { ShelterCell } from "./members-columns";
import type { MemberRow } from "./use-members-query";

interface MembersMobileCardProps {
  member: MemberRow;
  roles: string[];
  statuses: string[];
}

/** Mobile card view for one member row — desktop uses the DataTable instead. */
export function MembersMobileCard({ member, roles, statuses }: MembersMobileCardProps) {
  return (
    <div className="rounded-lg border border-base-300 bg-base-100 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <Link href={`/admin/members/${member.id}`} className="link link-hover font-medium">
            {member.name || member.email || "Unnamed member"}
          </Link>
          <div className="truncate text-base-content/60 text-sm">{member.email}</div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <RoleBadge role={member.role ?? "applicant"} />
            <StatusBadge status={member.status ?? "pending"} />
            <ShelterCell shelterStatus={member.shelterStatus} />
          </div>
        </div>
        <MemberActions
          member={{
            id: member.id,
            name: member.name,
            email: member.email,
            phone: member.phone,
            role: member.role,
            status: member.status,
            admin_roles: member.adminRoles,
            invited_at: member.invitedAt,
          }}
          roles={roles}
          statuses={statuses}
        />
      </div>
    </div>
  );
}
