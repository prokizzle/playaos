import { OpenAPIHono } from "@hono/zod-openapi";
import { getApplicationById, listApplications } from "@playa-os/db";

import { decodeCursor, paginate } from "../../lib/cursor";
import { requireApiScope } from "../../middleware/api-key-auth";
import { canAccessMemberRow, requireMember, scopeToMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { presentApplication } from "./application-presenter";
import { getApplicationRoute, listApplicationsRoute } from "./applications-routes";

export const applicationsRouter = new OpenAPIHono();

applicationsRouter.use("*", ...withApiKeyAndMember());

applicationsRouter.openapi(listApplicationsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  const { status, year, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  // Member-scoped (PLA-1195): non-admins are pinned to their own application.
  const apps = await listApplications(orgId, { status, year, userId: scopeToMember(c), limit: limit + 1, offset });
  const page = paginate(apps, limit, offset);
  return c.json({ data: page.data.map(presentApplication), nextCursor: page.nextCursor }, 200);
});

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
