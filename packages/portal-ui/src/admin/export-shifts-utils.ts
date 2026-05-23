export function getLeadRoleSlugs(shiftRoles?: { value: string; label: string; isLead?: boolean }[]): string[] {
  const configuredLeadSlugs = shiftRoles?.filter((r) => r.isLead).map((r) => r.value) ?? [];
  return configuredLeadSlugs.length > 0 ? configuredLeadSlugs : ["lead", "responsible_adult"];
}
