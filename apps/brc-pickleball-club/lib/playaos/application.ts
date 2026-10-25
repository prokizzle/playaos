import "server-only";
import { ApiClientError, type ApplicationEvent } from "@playaos/api-client";
import { assertApplicationScope, type ApplicationAdminContext } from "./applications";
import { readMemberCampYear } from "./member-context";
export type { ApplicationEvent } from "@playaos/api-client";

export async function getApplication(ctx: ApplicationAdminContext, id: string) {
  const year = await readMemberCampYear(ctx);
  try {
    const app = await ctx.client.admin.applications.getDetail(id);
    if (app.id !== id) throw new Error("Application response does not match the selected application.");
    assertApplicationScope(app, ctx, year);
    return app;
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 404) return null;
    throw error;
  }
}
/** Compatibility audit projection over the member-bound v1 activity contract. Failures remain failures. */
export async function getApplicationHistory(ctx: ApplicationAdminContext, id: string): Promise<ApplicationEvent[]> {
  const response = await ctx.client.admin.applications.activity(id);
  return response.data.map((item) => ({
    id: item.id,
    applicationId: id,
    actorId: null,
    actorName: item.actorName ?? item.fromEmail ?? null,
    type: (item.type === "message"
      ? item.direction === "inbound"
        ? "message_received"
        : "message_sent"
      : item.action === "status_changed"
        ? "status_change"
        : (item.action ?? "message_sent")) as ApplicationEvent["type"],
    timestamp: item.timestamp,
    metadata:
      item.type === "message"
        ? {
            ...item.details,
            direction: item.direction,
            fromEmail: item.fromEmail,
            subject: item.subject,
            body: item.body,
          }
        : item.details,
  }));
}
