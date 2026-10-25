import "server-only";
import type { ApplicationAdminContext } from "./applications";
export type { ApplicationAnnotations } from "@playaos/api-client";
export async function getAnnotations(ctx: ApplicationAdminContext, applicationId: string) {
  return ctx.client.admin.applications.getAnnotations(applicationId);
}
