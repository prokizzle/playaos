import type { ReactNode } from "react";

import { requirePlatformStaff } from "@/lib/platform-auth";

/**
 * Org provisioning is staff-only (ADR-135). Non-staff get a 404 before the client wizard renders.
 * The `createOrg` action re-checks independently; this layout only keeps the page from existing for them.
 */
export default async function NewOrgLayout({ children }: { children: ReactNode }) {
  await requirePlatformStaff();
  return children;
}
