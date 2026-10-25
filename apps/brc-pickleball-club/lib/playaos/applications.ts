import "server-only";
import type { ApplicationAdmin, ApplicationStatus } from "@playaos/api-client";
import type { BrcAdminContext } from "./admin-context";
import { readMemberCampYear } from "./member-context";
import { listAll } from "./pagination";

export type ApplicationAdminContext = BrcAdminContext;
export interface ApplicationFilters {
  status?: ApplicationStatus;
  q?: string;
  virginBurner?: "true" | "false";
  hasReferral?: "true" | "false";
}
// Compatibility display fields for the independently owned audit surface; no private enrichment reads.
export type EnrichedApplication = ApplicationAdmin & {
  member: { id: string; firstName: string | null; lastName: string | null; name: string | null; email: string | null };
};
export function assertApplicationScope(app: ApplicationAdmin, ctx: ApplicationAdminContext, year: number) {
  if (app.orgId !== ctx.claims.orgId || app.year !== year) {
    throw new Error("Application does not belong to the current camp and year.");
  }
}
export async function listApplications(
  ctx: ApplicationAdminContext,
  filters: ApplicationFilters = {},
): Promise<EnrichedApplication[]> {
  const year = await readMemberCampYear(ctx);
  const rows = await listAll((cursor) => ctx.client.admin.applications.list({ ...filters, year, cursor }));
  return rows.map((app) => {
    assertApplicationScope(app, ctx, year);
    return {
      ...app,
      member: {
        id: app.userId,
        firstName: app.firstName ?? null,
        lastName: app.lastName ?? null,
        name: [app.firstName, app.lastName].filter(Boolean).join(" ") || null,
        email: app.email ?? null,
      },
    };
  });
}
export type { ApplicationAdmin, ApplicationStatus } from "@playaos/api-client";
