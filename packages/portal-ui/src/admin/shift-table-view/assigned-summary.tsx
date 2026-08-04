import type { JSX } from "react";

import { SHIFT_ROLES } from "./shift-roles";
import type { ShiftRoleOption, Signup } from "./types";

export function AssignedSummary({
  signups,
  roleLabels = SHIFT_ROLES,
}: {
  signups: Signup[];
  roleLabels?: ShiftRoleOption[];
}): JSX.Element {
  const roleList = roleLabels;
  const leadSlugs = roleList.some((r) => r.isLead) ? roleList.filter((r) => r.isLead).map((r) => r.value) : ["lead"];
  const lead = signups.find((s) => leadSlugs.includes(s.role || ""));
  const roleCounts = new Map<string, number>();
  for (const s of signups) {
    const role = s.role || "volunteer";
    roleCounts.set(role, (roleCounts.get(role) || 0) + 1);
  }
  // Show lead name (if any) + total count + top 2 non-volunteer roles
  const nonVolunteerRoles = [...roleCounts.entries()]
    .filter(([r]) => r !== "volunteer")
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2);

  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs">
        <span className="font-medium">{signups.length} assigned</span>
        {lead && <span className="text-base-content/60"> — Lead: {lead.member_name.split(" ")[0]}</span>}
      </span>
      {nonVolunteerRoles.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {nonVolunteerRoles.map(([role, count]) => {
            const label = roleLabels.find((r) => r.value === role)?.label || role;
            return (
              <span key={role} className="badge badge-outline badge-xs">
                {count} {label}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
