import type { JSX } from "react";

import { getShiftRoleGroups } from "../shift-role-groups";
import { SHIFT_ROLES } from "./shift-roles";

export function ShiftRoleSelect({
  currentRole,
  onChange,
  roles = SHIFT_ROLES,
}: {
  currentRole?: string;
  onChange: (role: string) => void;
  roles?: { value: string; label: string; group: string }[];
}): JSX.Element {
  const { serviceRoles, campRoles } = getShiftRoleGroups(roles);
  return (
    <select
      className="select select-ghost select-xs w-full max-w-[140px]"
      value={currentRole || "volunteer"}
      onChange={(e) => onChange(e.target.value)}
      onClick={(e) => e.stopPropagation()}
    >
      <optgroup label="Service Shifts">
        {serviceRoles.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </optgroup>
      <optgroup label="Camp Shifts">
        {campRoles.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </optgroup>
    </select>
  );
}
