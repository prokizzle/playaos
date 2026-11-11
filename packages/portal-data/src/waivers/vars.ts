import { dbAdmin } from "@playa-os/db/client";
import { organizations } from "@playa-os/db/schema";
import { eq } from "drizzle-orm";

import type { ResolvedReadScope } from "../org/resolved-read-scope";
import type { WaiverVars } from "./interpolate";

// Resolve the runtime values for waiver placeholders: the org's display name
// (campName) and the year of the scope the waiver belongs to (eventYear). Used at
// every presentation boundary — admin preview, the builder live-preview, member
// sign view, and the signed-PDF generator — so they all substitute the same real
// values.
//
// The caller passes the scope it resolved (ADR-132, playa-0i3qp.11.4.8): there is
// no active-year default, so a waiver for one event never shows another's year.
export async function getWaiverVars(orgId: string, scope: ResolvedReadScope): Promise<WaiverVars> {
  const org = await dbAdmin.query.organizations.findFirst({
    columns: { name: true },
    where: eq(organizations.id, orgId),
  });
  return waiverVarsFor(org?.name, scope.year);
}

/** The placeholder values for an org name already loaded, so a page rendering many bodies reads it once. */
export function waiverVarsFor(orgName: string | null | undefined, year: number): WaiverVars {
  return { campName: orgName ?? "", eventYear: year };
}
