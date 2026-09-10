import { OpenAPIHono } from "@hono/zod-openapi";
import { bulkInviteByEmail, listAccounts } from "@playa-os/db";

import { requireApiScope } from "../../middleware/api-key-auth";
import { withApiKey } from "../../middleware/with-api-key";
import { presentAccount } from "./account-presenter";
import { bulkInviteRoute, listRoute } from "./accounts-routes";

export const accountsRouter = new OpenAPIHono();

// Org-level (ADR-086): account management is an admin surface — the key acts as the camp, no member token.
accountsRouter.use("*", ...withApiKey());

accountsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { limit, offset } = c.req.valid("query");
  const rows = await listAccounts(orgId, { limit, offset });
  return c.json(rows.map(presentAccount), 200);
});

accountsRouter.openapi(bulkInviteRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { emails } = c.req.valid("json");
  const results = await bulkInviteByEmail(orgId, emails);
  return c.json(results, 200);
});
