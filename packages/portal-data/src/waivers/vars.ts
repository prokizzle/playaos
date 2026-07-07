import { dbAdmin } from "@playa-os/db/client";
import { organizations } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";

import { getActiveCampYear } from "../queries/active-year";
import type { WaiverVars } from "./interpolate";

// Resolve the runtime values for waiver placeholders: the org's display name
// (campName) and its active camp year (eventYear). Used at every presentation
// boundary — admin preview, the builder live-preview, member sign view, and the
// signed-PDF generator — so they all substitute the same real values.
//
// Pass `eventYear` when the caller already resolved the active year, to skip the
// duplicate getActiveCampYear query.
export async function getWaiverVars(orgId: string, eventYear?: number): Promise<WaiverVars> {
  const [org, resolvedYear] = await Promise.all([
    dbAdmin.query.organizations.findFirst({ columns: { name: true }, where: eq(organizations.id, orgId) }),
    eventYear ?? getActiveCampYear(orgId),
  ]);
  return { campName: org?.name ?? "", eventYear: resolvedYear };
}
