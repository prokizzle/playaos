import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createPersonalItem,
  currentBmYear,
  deletePersonalItem,
  getResolvedPackingList,
  listPersonalItems,
  PACKING_ITEM_STATUSES,
  setPackingItemStatus,
  togglePersonalItemStatus,
} from "@playa-os/db";
import { isKnownPackingSlug } from "@playa-os/portal-data/queries/packing";

import { NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

/**
 * Camp-scoped packing (PLA-1197, gap G1).
 *
 * Adapters over the ADR-071 read-time resolver — the curated global base in
 * `packing_template_items`, the camp layer, and the member's personal layer,
 * merged by `getResolvedPackingList`. No org-scoped Drizzle here (ADR-054,
 * PLA-903).
 *
 * Every route is member-scoped: packing is one person's list, so the acting
 * member is always the subject and there is no `memberId` parameter to widen.
 * `requireMember()` fails closed, so an org key alone is a 401 (ADR-086).
 *
 * Identity for base/camp items is the **slug**, never the row uuid — the base is
 * regenerated wholesale and uuids do not survive it (ADR-071). Slugs are
 * `${category}/${name}` and therefore contain a `/`, so the status route takes
 * the slug in the **body**; as a path segment it would be unroutable.
 */

const ResolvedItemSchema = z
  .object({
    slug: z.string(),
    category: z.string(),
    name: z.string(),
    notes: z.string().nullable(),
    shelters: z.array(z.string()),
    qty: z.number().nullable(),
    unit: z.string().nullable(),
    source: z.string().nullable(),
    contested: z.string().nullable(),
    sortOrder: z.number().int(),
    sourceList: z.string().optional(),
    layer: z.enum(["global", "camp", "personal"]),
    status: z.string().nullable(),
    memberNotes: z.string().nullable().openapi({ description: "The member's own annotation, not the item's notes" }),
    containerId: z.string().nullable(),
    containerName: z.string().nullable(),
  })
  .openapi("PackingItem");

const PackingListResponseSchema = z
  .object({ items: z.array(ResolvedItemSchema), year: z.number().int() })
  .openapi("PackingListResponse");

const PersonalItemSchema = z
  .object({
    id: z.string(),
    catalogItemId: z.string().nullable(),
    name: z.string(),
    category: z.string(),
    tags: z.array(z.string()),
    qty: z.number(),
    unit: z.string().nullable(),
    status: z.string(),
    containerId: z.string().nullable(),
    notes: z.string().nullable(),
  })
  .openapi("PackingPersonalItem");

const PersonalItemListResponseSchema = z
  .object({ items: z.array(PersonalItemSchema) })
  .openapi("PackingPersonalItemListResponse");

const OkSchema = z.object({ ok: z.literal(true) }).openapi("PackingOk");
const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("PackingError");

const memberAuthResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
  429: rateLimit429(ErrorSchema),
};

const listRoute = createRoute({
  method: "get",
  path: "/packing",
  tags: ["Packing"],
  summary: "Get the acting member's resolved packing list",
  description:
    "The curated base, the camp layer and the member's personal layer merged at read time (ADR-071), with hides, overrides and per-item status applied. Requires the members:read scope and a member token; the list is always the acting member's.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    query: z.object({
      year: z.coerce.number().int().optional().openapi({ description: "Camp year; defaults to the current BM year" }),
      shelter: z
        .string()
        .optional()
        .openapi({ description: "Shelter type filter; defaults to the member's own shelter preference" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: PackingListResponseSchema } }, description: "Resolved list" },
    ...memberAuthResponses,
  },
});

const setStatusRoute = createRoute({
  method: "put",
  path: "/packing/items/status",
  tags: ["Packing"],
  summary: "Set the acting member's status for one packing item",
  description:
    "Writes `packing_item_status`, keyed on slug (ADR-071). The slug is in the body rather than the path because slugs are `${category}/${name}` and contain a `/`. Requires the members:write scope and a member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            slug: z.string().min(1).openapi({ description: "Item identity, e.g. shelter-setup/rebar-caps" }),
            status: z.enum(PACKING_ITEM_STATUSES),
            year: z.number().int().optional(),
            shelter: z.string().optional().openapi({
              description:
                "The shelter the list was read under, if GET /packing was called with one. Validation filters by shelter, so an override must be repeated here or a shelter-specific item is rejected.",
            }),
          }),
        },
      },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: OkSchema } }, description: "Status written" },
    400: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Slug does not resolve in the caller's list",
    },
    ...memberAuthResponses,
  },
});

const listPersonalRoute = createRoute({
  method: "get",
  path: "/packing/personal-items",
  tags: ["Packing"],
  summary: "List the acting member's personal packing items",
  description: "The personal layer only. Requires the members:read scope and a member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object({ containerId: z.string().uuid().optional() }) },
  responses: {
    200: { content: { "application/json": { schema: PersonalItemListResponseSchema } }, description: "Personal items" },
    ...memberAuthResponses,
  },
});

const createPersonalRoute = createRoute({
  method: "post",
  path: "/packing/personal-items",
  tags: ["Packing"],
  summary: "Add a personal packing item",
  description: "Requires the members:write scope and a member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            name: z.string().min(1),
            category: z.string().min(1),
            qty: z.number().int().positive().optional(),
            unit: z.string().nullable().optional(),
            notes: z.string().nullable().optional(),
          }),
        },
      },
    },
  },
  responses: {
    201: {
      content: { "application/json": { schema: z.object({ id: z.string() }).openapi("PackingPersonalItemCreated") } },
      description: "Created",
    },
    ...memberAuthResponses,
  },
});

const togglePersonalRoute = createRoute({
  method: "patch",
  path: "/packing/personal-items/{id}",
  tags: ["Packing"],
  summary: "Toggle a personal item between need and have",
  description:
    "Flips the item between `need` and `have` — it does not set `packed`; use the item-status route for the full vocabulary. Ownership is enforced in the domain layer: an item belonging to another member is a no-op, reported here as 404 so an id cannot be used to probe for existence. Requires the members:write scope and a member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: { content: { "application/json": { schema: OkSchema } }, description: "Toggled" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...memberAuthResponses,
  },
});

const deletePersonalRoute = createRoute({
  method: "delete",
  path: "/packing/personal-items/{id}",
  tags: ["Packing"],
  summary: "Delete a personal packing item",
  description:
    "Ownership is enforced in the domain layer; another member's item is a no-op, reported as 404. Requires the members:write scope and a member token.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: { content: { "application/json": { schema: OkSchema } }, description: "Deleted" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...memberAuthResponses,
  },
});

export const packingRouter = new OpenAPIHono();

packingRouter.use("*", ...withApiKeyAndMember());

packingRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const { supabaseUserId } = requireMember(c);
  const { year, shelter } = c.req.valid("query");
  const resolvedYear = year ?? currentBmYear();
  const items = await getResolvedPackingList({ supabaseUserId, orgId, year: resolvedYear, shelter });
  return c.json({ items, year: resolvedYear }, 200);
});

packingRouter.openapi(setStatusRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const { supabaseUserId } = requireMember(c);
  const { slug, status, year, shelter } = c.req.valid("json");
  const resolvedYear = year ?? currentBmYear();
  // `setPackingItemStatus` upserts whatever slug it is handed — it carries no FK and
  // no org check. Unvalidated, that writes orphan rows for any typo, and for a
  // synthetic `camp:<uuid>` slug it would let a member holding one camp's key set
  // status against another camp's layer item. Check the slug resolves in *this*
  // caller's list first, the same guard the portal route applies.
  // `shelter` has to travel with the write: the resolver filters base items by
  // shelter, so validating without the caller's override resolves their *assigned*
  // shelter instead and rejects an item they are legitimately looking at.
  if (!(await isKnownPackingSlug({ supabaseUserId, orgId, year: resolvedYear, slug, shelter }))) {
    throw new ValidationError("Unknown packing item");
  }
  await setPackingItemStatus(supabaseUserId, slug, resolvedYear, status);
  return c.json({ ok: true as const }, 200);
});

packingRouter.openapi(listPersonalRoute, async (c) => {
  requireApiScope(c, "members:read");
  const { supabaseUserId } = requireMember(c);
  const { containerId } = c.req.valid("query");
  const items = await listPersonalItems(supabaseUserId, containerId ? { containerId } : undefined);
  return c.json({ items }, 200);
});

packingRouter.openapi(createPersonalRoute, async (c) => {
  requireApiScope(c, "members:write");
  const { supabaseUserId } = requireMember(c);
  const row = await createPersonalItem(supabaseUserId, c.req.valid("json"));
  return c.json(row, 201);
});

packingRouter.openapi(togglePersonalRoute, async (c) => {
  requireApiScope(c, "members:write");
  const { supabaseUserId } = requireMember(c);
  const { id } = c.req.valid("param");
  // The domain helpers scope every write to the caller's own supabaseUserId, so a
  // foreign id matches nothing and silently no-ops. Silent success would tell a
  // caller the write landed when it did not, so confirm ownership first and 404
  // otherwise — the same shape used elsewhere on v1, where a foreign id must not
  // be an existence oracle.
  const owned = await listPersonalItems(supabaseUserId);
  if (!owned.some((item) => item.id === id)) throw new NotFoundError("Personal item", id);
  await togglePersonalItemStatus(supabaseUserId, id);
  return c.json({ ok: true as const }, 200);
});

packingRouter.openapi(deletePersonalRoute, async (c) => {
  requireApiScope(c, "members:write");
  const { supabaseUserId } = requireMember(c);
  const { id } = c.req.valid("param");
  const owned = await listPersonalItems(supabaseUserId);
  if (!owned.some((item) => item.id === id)) throw new NotFoundError("Personal item", id);
  await deletePersonalItem(supabaseUserId, id);
  return c.json({ ok: true as const }, 200);
});
