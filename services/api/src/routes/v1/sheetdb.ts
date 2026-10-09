import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { SheetdbError, SheetdbNotEnabledError } from "@playa-os/portal-data/sheetdb/errors";
import { syncGoogleSheets } from "@playa-os/portal-data/sheetdb/service";

import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() });
const route = createRoute({
  method: "post",
  path: "/admin/bookkeeping/sheets/sync",
  tags: ["Reports"],
  summary: "Sync all seven camp Google Sheets tabs",
  description:
    "Requires members:write and an active admin member token. Uses the camp's Vault-backed SheetDB configuration and active year. Clears and rewrites all seven tabs; partial failures name the tabs requiring repair.",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: {
      description: "Completed tab counts",
      content: {
        "application/json": {
          schema: z
            .object({ year: z.number().int(), tabs: z.array(z.object({ name: z.string(), rows: z.number().int() })) })
            .openapi("SheetdbSyncResult"),
        },
      },
    },
    401: { description: "Authentication required", content: { "application/json": { schema: ErrorSchema } } },
    403: {
      description: "Admin/write scope required or camp export setup incomplete",
      content: { "application/json": { schema: ErrorSchema } },
    },
    502: { description: "SheetDB or partial tab failure", content: { "application/json": { schema: ErrorSchema } } },
    429: rateLimit429(ErrorSchema),
  },
});

export const sheetdbRouter = new OpenAPIHono();
sheetdbRouter.use("*", ...withApiKeyAndMember());
sheetdbRouter.openapi(route, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  try {
    return c.json(await syncGoogleSheets(orgId), 200);
  } catch (error) {
    if (error instanceof SheetdbNotEnabledError)
      return c.json({ error: error.message, code: "SHEETDB_NOT_ENABLED" }, 403);
    if (error instanceof SheetdbError) return c.json({ error: error.message, code: "SHEETDB_SYNC_FAILED" }, 502);
    throw error;
  }
});
