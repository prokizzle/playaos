interface ShiftRole {
  value: string;
  label: string;
  group: string;
}

export function getShiftRoleGroups(roles: ShiftRole[]) {
  return {
    serviceRoles: roles.filter(isServiceRole),
    campRoles: roles.filter((role) => role.group === "camp" || role.group === "Camp"),
  };
}

function isServiceRole(role: ShiftRole) {
  return role.group === "service" || role.group === "Service" || role.group === "waffle" || role.group === "general";
}
