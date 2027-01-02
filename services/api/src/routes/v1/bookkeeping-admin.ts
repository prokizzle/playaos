import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import { SettingsError } from "@playa-os/portal-data/settings/admin";
import {
  bookkeepingOperationResultSchema,
  bookkeepingOperationSchema,
  runBookkeepingOperation,
} from "@playa-os/portal-data/settings/bookkeeping-admin";

import { ConflictError, NotFoundError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const error = z.object({ error: z.string(), code: z.string() });
const rejected = { description: "Request rejected", content: { "application/json": { schema: error } } };
const route = createRoute({
  method: "post",
  path: "/admin/bookkeeping/operations",
  tags: ["Bookkeeping"],
  summary:
    "Close a camp year, start the next one, make a planning year active, re-check a year's event link, or save lessons",
  description:
    "`close` finalizes the active year and archives its event. With `startNext: true` it also starts the next year and makes it active in the same transaction, and returns it as `next`. For `close` with `startNext`, read `next.activationBlocker`, not the top-level field; `next` is null when that year was already finalized. Without `startNext`, no year is active until `rollover`.\n\n`rollover` starts the year after a finalized `year` and makes it active, copying vendors, inventory and important dates, not fee tiers. A next year already in planning is made active as it is, with nothing copied; one already active or finalized answers 409.\n\nA started year stays in planning when it cannot be made active, and `activationBlocker` says why: `another_year_active`, `later_year_finalized` (the started year fills a gap before a year that is already finalized), `import_unverified` (an imported year that is not verified), `event_archived`, or `event_unresolved` (see the event's `link` and `blocker`). A `rollover` into a year that was already in planning answers 409 with the reason instead.\n\n`activate` makes a planning year active. It is the way forward for a year left in planning, and repeating it on the active year only re-checks its event. It answers 409 when another year is active or the year is finalized. A year whose event is archived becomes active with the event's `link` as `blocked`; the event stays archived. Missing fee tiers never block it.\n\nMaking a year active publishes its event only when the event already has dates and a timezone.\n\n`resync` re-runs a camp year's event link without changing its status: the way back for a year whose event mapping is unresolved, for example after several events claimed the year and the extras were re-dated or archived. Only planning and active years: `resync` on a finalized year answers 409 and changes nothing, because its sync would archive the event.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { required: true, content: { "application/json": { schema: bookkeepingOperationSchema } } } },
  responses: {
    200: {
      description:
        "Saved. `event` is the year's main event afterwards: `publication` is `needs_dates` when an active year's event still needs dates and a timezone to be public, and `link` is `ambiguous` when several events claim the year.",
      content: { "application/json": { schema: bookkeepingOperationResultSchema } },
    },
    400: rejected,
    401: rejected,
    403: rejected,
    404: rejected,
    409: rejected,
    429: rateLimit429(error),
  },
});
export const bookkeepingAdminRouter = new OpenAPIHono();
bookkeepingAdminRouter.use("*", ...withApiKeyAndMember());
bookkeepingAdminRouter.openapi(route, async (c) => {
  const { orgId } = requireApiScope(c, "dues:write");
  requireAdminMember(c);
  try {
    return c.json(await runBookkeepingOperation(orgId, c.req.valid("json")), 200);
  } catch (error) {
    if (error instanceof SettingsError) {
      if (error.code === "not_found") throw new NotFoundError(error.message);
      throw new ConflictError(error.message);
    }
    throw error;
  }
});
