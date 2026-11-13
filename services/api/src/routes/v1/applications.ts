import { OpenAPIHono } from "@hono/zod-openapi";
import { getApplicationById, listApplications } from "@playa-os/db";

import { decodeCursor, paginate } from "../../lib/cursor";
import { rejectInvalidScopeParams, resolveCallerOptionalListScope } from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { canAccessMemberRow, isActiveAdminMember, requireMember, scopeToMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { presentApplication } from "./application-presenter";
import { getApplicationRoute, listApplicationsRoute } from "./applications-routes";

export const applicationsRouter = new OpenAPIHono();

applicationsRouter.use("*", ...withApiKeyAndMember());

applicationsRouter.openapi(
  listApplicationsRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "applications:read");
    const { status, year, eventId, limit, cursor } = c.req.valid("query");
    const offset = decodeCursor(cursor);
    // Member-scoped (PLA-1195): non-admins are pinned to their own application. Authorize the
    // member before resolving the scope, so a scope error never reaches an unauthenticated caller.
    const userId = scopeToMember(c);
    // Drafts are admin-only (ADR-128): a hidden draft eventId is 404 like an unknown one, and the
    // all-years list leaves draft rows out in the query, before paging.
    const seesDrafts = isActiveAdminMember(requireMember(c));
    const scope = await resolveCallerOptionalListScope(orgId, { year, eventId }, seesDrafts);
    const apps = await listApplications(orgId, {
      status,
      ...scope,
      hideDraftEvents: !seesDrafts,
      userId,
      limit: limit + 1,
      offset,
    });
    const page = paginate(apps, limit, offset);
    return c.json({ data: page.data.map(presentApplication), nextCursor: page.nextCursor }, 200);
  },
  rejectInvalidScopeParams,
);

applicationsRouter.openapi(getApplicationRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  const { id } = c.req.valid("param");
  const member = requireMember(c);
  const app = await getApplicationById(id, orgId);
  // 404 rather than 403 for a foreign application so ids are not an oracle.
  if (!app || !canAccessMemberRow(member, app.userId)) {
    return c.json({ error: "Application not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(presentApplication(app), 200);
});
