"use server";

import { getPlatformUser, requireOrgAccess } from "@/lib/platform-auth";

/**
 * Resolve the active org's display name for the sidebar header, gated by
 * `requireOrgAccess` (owner OR active super_admin). Returns null when the caller
 * isn't authenticated or lacks access — the nav then falls back to a generic label.
 */
export async function getPlatformOrgName(orgId: string): Promise<string | null> {
  const user = await getPlatformUser();
  if (!user) return null;
  const org = await requireOrgAccess(orgId, user.id);
  return org?.name ?? null;
}
