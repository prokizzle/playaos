export type DirectoryNameDisplay = "name" | "playa_name" | "both";

export function deriveDirectoryDisplayName(
  firstName: string,
  lastName: string,
  pref: DirectoryNameDisplay,
  playaName: string | null | undefined,
): string {
  const fullName = `${firstName || ""} ${lastName || ""}`.trim();
  const parts = fullName.split(/\s+/);
  const shortName = parts.length <= 1 ? parts[0] || "Unknown" : `${parts[0]} ${parts[parts.length - 1][0]}.`;
  const playa = playaName?.trim();
  if (pref === "playa_name") return playa || shortName;
  if (pref === "both") return playa ? `${shortName} "${playa}"` : shortName;
  return shortName;
}
