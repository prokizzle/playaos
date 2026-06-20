import { OpenAPIHono } from "@hono/zod-openapi";
import { getApplicationById, listApplications } from "@playa-os/db";

import { decodeCursor, paginate } from "../../lib/cursor";
import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { presentApplication } from "./application-presenter";
import { getApplicationRoute, listApplicationsRoute } from "./applications-routes";

export const applicationsRouter = new OpenAPIHono();

applicationsRouter.use("*", ...withApiKey());

applicationsRouter.openapi(listApplicationsRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  const { status, year, limit, cursor } = c.req.valid("query");
  const offset = decodeCursor(cursor);
  const apps = await listApplications(orgId, { status, year, limit: limit + 1, offset });
  const page = paginate(apps, limit, offset);
  return c.json({ data: page.data.map(presentApplication), nextCursor: page.nextCursor }, 200);
});

applicationsRouter.openapi(getApplicationRoute, async (c) => {
  const { orgId } = requireApiScope(c, "applications:read");
  const { id } = c.req.valid("param");
  const app = await getApplicationById(id, orgId);
  if (!app) {
    return c.json({ error: "Application not found", code: "NOT_FOUND" }, 404);
  }
  return c.json(presentApplication(app), 200);
});
