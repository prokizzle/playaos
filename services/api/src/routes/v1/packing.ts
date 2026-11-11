import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createPersonalItem,
  deletePersonalItem,
  getResolvedPackingList,
  listPersonalItems,
  PACKING_ITEM_STATUSES,
  type PackingShelterScope,
  setPackingItemStatus,
  togglePersonalItemStatus,
  unpackAllForYear,
} from "@playa-os/db";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { isKnownPackingSlug } from "@playa-os/portal-data/queries/packing";
import {
  createPackingCategory,
  deletePackingCampItemBySlug,
  deletePackingCategory,
  listPackingCampAdmin,
  updatePackingCategory,
  upsertPackingCampItem,
} from "@playa-os/portal-data/queries/packing-camp";
import {
  ConflictError as PortalConflictError,
  NotFoundError as PortalNotFoundError,
  ValidationError as PortalValidationError,
} from "@playa-os/portal-infra/errors";

import { ApiError, ConflictError, NotFoundError, ValidationError } from "../../lib/errors";
import {
  type EventStorageScopeOptions,
  eventRequired409,
  eventScopeBody,
  eventScopeQuery,
  rejectInvalidScopeParams,
  resolveOptionalEventStorageYear,
} from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isActiveAdminMember, type MemberContext, requireMember } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { registerPackingOrganizerRoutes } from "./packing-organizer";
import { rateLimit429 } from "./shared/rate-limit-response";

/**
 * The camp year a packing request reads or writes (ADR-132, playa-0i3qp.11.3.10). Packing status
 * and the camp layer's usage counts are keyed by year, so an `eventId` resolves to its year, and a
 * year-only request that matches several events is 409 EVENT_REQUIRED. With neither param the
 * camp's active year is used, as before. Two events in one year share the year's statuses
 * (playa-0i3qp.11.64).
 */
async function packingYear(orgId: string, params: { year?: number; eventId?: string }): Promise<number> {
  return (await packingScope(orgId, params)).year;
}

/**
 * The year from {@link packingYear}, plus the shelters the shelter filter may read
 * (playa-0i3qp.11.5.12): the request's event, or the annual year when that year has no event. With
 * neither param the active year names no event, so the filter reads no assignment and falls back to
 * the explicit `shelter` or the account preference.
 */
async function packingScope(
  orgId: string,
  params: { year?: number; eventId?: string },
  options: EventStorageScopeOptions = {},
): Promise<{ year: number; shelterScope: PackingShelterScope }> {
  const scope = await resolveOptionalEventStorageYear(orgId, params, options);
  if (scope.eventId && scope.year !== undefined) {
    return { year: scope.year, shelterScope: { kind: "event", eventId: scope.eventId } };
  }
  if (scope.year !== undefined) return { year: scope.year, shelterScope: { kind: "annual", year: scope.year } };
  return { year: await getActiveCampYear(orgId), shelterScope: { kind: "none" } };
}

/**
 * Drafts are admin-only (ADR-128, playa-0i3qp.11.3.18). A non-admin naming a draft `eventId` on a
 * member packing route gets 404 rather than reading or writing under the draft's year. A year-only
 * request leaves drafts out of the year's events, so the shelter filter never reads the member's
 * assignment in a draft: a draft-only year reads as annual.
 */
function memberDraftVisibility(member: MemberContext, eventId: string | undefined): EventStorageScopeOptions {
  if (isActiveAdminMember(member)) return {};
  return eventId === undefined ? { hideDraftCandidates: true } : { seesDrafts: false };
}

function mapPortalError(err: unknown): never {
  if (err instanceof PortalValidationError) throw new ValidationError(err.message, err.fields);
  if (err instanceof PortalConflictError) throw new ConflictError(err.message);
  if (err instanceof PortalNotFoundError) throw new ApiError(err.message, "NOT_FOUND", 404);
  throw err;
}

/**
 * Camp-scoped packing (PLA-1197 member half + PLA-1204 admin camp layer).
 *
 * Member routes adapt the ADR-071 read-time resolver — curated base, camp
 * layer, and personal layer via `getResolvedPackingList`. Camp-layer admin
 * read/upsert goes through `portal-data` (`listPackingCampItems` /
 * `upsertPackingCampItem`). No org-scoped Drizzle here (ADR-054, PLA-903).
 *
 * Member list/status/personal routes are self-scoped: the acting member is
 * always the subject (`requireMember()` fails closed — org key alone → 401,
 * ADR-086). Camp-items additionally require admin/super_admin (ADR-087).
 *
 * Identity for base/camp items is the **slug**, never the row uuid — the base is
 * regenerated wholesale and uuids do not survive it (ADR-071). Slugs are
 * `${category}/${name}` (or `camp:<uuid>` for standalone camp adds) and may
 * contain a `/`, so status / upsert take the slug in the **body**.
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

const PackingCampItemSchema = z
  .object({
    slug: z.string(),
    id: z.string().uuid(),
    categoryId: z.string().uuid(),
    categoryName: z.string(),
    name: z.string(),
    notes: z.string().nullable(),
    sortOrder: z.number().int(),
    overridesSlug: z.string().nullable(),
  })
  .openapi("PackingCampItem");

const PackingCampAdminItemSchema = PackingCampItemSchema.extend({ usageCount: z.number().int().nonnegative() }).openapi(
  "PackingCampAdminItem",
);

const PackingCampCategorySchema = z
  .object({ id: z.string().uuid(), name: z.string(), sortOrder: z.number().int() })
  .openapi("PackingCampCategory");

const PackingCampItemListResponseSchema = z
  .object({
    categories: z.array(PackingCampCategorySchema),
    items: z.array(PackingCampAdminItemSchema),
    year: z.number().int(),
  })
  .openapi("PackingCampItemListResponse");

/** A member write route's 403: the key's scope, or an archived event (ADR-132: archived is read-only). */
const readOnly403 = {
  content: { "application/json": { schema: ErrorSchema } },
  description: "Insufficient scope, or EVENT_READ_ONLY: the event, or every event in the year, is archived",
};

const memberAuthResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Insufficient scope" },
  429: rateLimit429(ErrorSchema),
};

/** Errors of an `eventId`/`year` scope: invalid or disagreeing params, a foreign event, an ambiguous year. */
const scopeResponses = {
  400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid scope params" },
  404: { content: { "application/json": { schema: ErrorSchema } }, description: "Event not found" },
  409: eventRequired409,
};

/** {@link scopeResponses} for a member route, where drafts are admin-only (playa-0i3qp.11.3.18). */
const memberScopeResponses = {
  ...scopeResponses,
  400: {
    content: { "application/json": { schema: ErrorSchema } },
    description: "Invalid scope params (for an admin, an `eventId` that disagrees with `year`)",
  },
  404: {
    content: { "application/json": { schema: ErrorSchema } },
    description:
      "Event not found. For a non-admin member also a draft event, or an `eventId` that disagrees with `year` (a 400 would confirm a hidden event, ADR-128)",
  },
};

const listCampItemsRoute = createRoute({
  method: "get",
  path: "/packing/camp-items",
  tags: ["Packing"],
  summary: "List camp packing-layer items",
  description:
    "Admin-only. Returns categories (including empty ones) and camp items keyed by published slug (`overrides_slug`, or `camp:<uuid>`), with member status usage counts for the requested camp year. Requires members:read, a member token, and admin/super_admin (ADR-087).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { query: z.object(eventScopeQuery) },
  responses: {
    200: {
      content: { "application/json": { schema: PackingCampItemListResponseSchema } },
      description: "Camp packing items",
    },
    ...scopeResponses,
    ...memberAuthResponses,
  },
});

const upsertCampItemRoute = createRoute({
  method: "put",
  path: "/packing/camp-items",
  tags: ["Packing"],
  summary: "Upsert a camp packing-layer item",
  description:
    "Admin-only. Upserts by slug: template slugs become overrides (`overrides_slug`, name must match the template); `camp:<uuid>` upserts a standalone camp row. Category must already exist (name match). Requires members:write, a member token, and admin/super_admin (ADR-087).",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            slug: z.string().min(1).max(200),
            name: z.string().min(1).max(200),
            category: z.string().min(1).max(100),
            notes: z.string().max(2000).nullable().optional(),
            sortOrder: z.number().int().optional(),
          }),
        },
      },
    },
  },
  responses: {
    200: {
      content: { "application/json": { schema: PackingCampItemSchema } },
      description: "Upserted camp packing item",
    },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Validation error" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Category not found" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Conflict" },
    ...memberAuthResponses,
  },
});

const createCampCategoryRoute = createRoute({
  method: "post",
  path: "/packing/camp-categories",
  tags: ["Packing"],
  summary: "Create camp packing category",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({ name: z.string().min(1).max(100), sortOrder: z.number().int().optional() }),
        },
      },
    },
  },
  responses: {
    201: { content: { "application/json": { schema: OkSchema } }, description: "Created" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Category name already exists" },
    ...memberAuthResponses,
  },
});

const updateCampCategoryRoute = createRoute({
  method: "patch",
  path: "/packing/camp-categories/{id}",
  tags: ["Packing"],
  summary: "Update camp packing category",
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    params: z.object({ id: z.string().uuid() }),
    body: {
      content: {
        "application/json": {
          schema: z.object({ name: z.string().min(1).max(100), sortOrder: z.number().int().optional() }),
        },
      },
    },
  },
  responses: {
    200: { content: { "application/json": { schema: OkSchema } }, description: "Updated" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Category name already exists" },
    ...memberAuthResponses,
  },
});

const deleteCampCategoryRoute = createRoute({
  method: "delete",
  path: "/packing/camp-categories/{id}",
  tags: ["Packing"],
  summary: "Delete empty camp packing category",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ id: z.string().uuid() }) },
  responses: {
    200: { content: { "application/json": { schema: OkSchema } }, description: "Deleted" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Category has items" },
    ...memberAuthResponses,
  },
});

const deleteCampItemRoute = createRoute({
  method: "delete",
  path: "/packing/camp-items",
  tags: ["Packing"],
  summary: "Delete camp packing item by slug",
  description:
    "Standalone camp item tracking is removed across years. Removing a template override preserves tracking for the curated item.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: z.object({ slug: z.string().min(1).max(200) }) } } } },
  responses: {
    200: { content: { "application/json": { schema: OkSchema } }, description: "Deleted" },
    400: { content: { "application/json": { schema: ErrorSchema } }, description: "Invalid camp item slug" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    409: { content: { "application/json": { schema: ErrorSchema } }, description: "Slug targets a template override" },
    ...memberAuthResponses,
  },
});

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
      ...eventScopeQuery,
      shelter: z
        .string()
        .optional()
        .openapi({ description: "Shelter type filter; defaults to the member's own shelter preference" }),
    }),
  },
  responses: {
    200: { content: { "application/json": { schema: PackingListResponseSchema } }, description: "Resolved list" },
    ...memberScopeResponses,
    ...memberAuthResponses,
  },
});

const setStatusRoute = createRoute({
  method: "put",
  path: "/packing/items/status",
  tags: ["Packing"],
  summary: "Set the acting member's status for one packing item",
  description: `Writes \`packing_item_status\`, keyed on slug (ADR-071). The slug is in the body rather than the path because slugs are \`\${category}/\${name}\` and contain a \`/\`. Requires the members:write scope and a member token.`,
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: {
      content: {
        "application/json": {
          schema: z.object({
            slug: z.string().min(1).openapi({ description: "Item identity, e.g. shelter-setup/rebar-caps" }),
            status: z.enum(PACKING_ITEM_STATUSES),
            ...eventScopeBody,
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
      description: "Slug does not resolve in the caller's list, or invalid scope params",
    },
    404: {
      content: { "application/json": { schema: ErrorSchema } },
      description:
        "Packing item no longer exists (deleted concurrently), or event not found. For a non-admin member also a draft event, or an `eventId` that disagrees with `year` (ADR-128)",
    },
    409: eventRequired409,
    ...memberAuthResponses,
    403: readOnly403,
  },
});

const UnpackAllResponseSchema = z
  .object({
    ok: z.literal(true),
    year: z.number().int(),
    unpacked: z.number().int().nonnegative().openapi({ description: "Statuses moved from packed to have" }),
    unplaced: z.number().int().nonnegative().openapi({ description: "Bag placements removed" }),
  })
  .openapi("PackingUnpackAllResponse");

const unpackAllRoute = createRoute({
  method: "post",
  path: "/packing/unpack-all",
  tags: ["Packing"],
  summary: "Unpack everything for the acting member's camp year",
  description: `Resets the acting member's packing for one camp year in one transaction: every \`packed\` status becomes \`have\` and every bag placement for that year is removed. \`need\`, \`nope\`, \`camp_has\` and member notes are untouched. Packing status is per year, not per event or camp (ADR-071 amendment), so this also resets the year for every other event that year and every other camp the member belongs to. \`year\` or \`eventId\` is required: the year is never taken from the camp's active year. Requires the members:write scope and a member token.`,
  security: [{ apiKey: [], memberToken: [] }],
  request: {
    body: { content: { "application/json": { schema: z.object({ ...eventScopeBody }) } } },
  },
  responses: {
    200: { content: { "application/json": { schema: UnpackAllResponseSchema } }, description: "Year unpacked" },
    ...memberScopeResponses,
    400: {
      content: { "application/json": { schema: ErrorSchema } },
      description: "Neither year nor eventId given, or invalid scope params",
    },
    ...memberAuthResponses,
    403: readOnly403,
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
registerPackingOrganizerRoutes(packingRouter);

packingRouter.openapi(
  listCampItemsRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    requireAdminMember(c);
    const year = await packingYear(orgId, c.req.valid("query"));
    try {
      const result = await listPackingCampAdmin(orgId, year);
      return c.json(result, 200);
    } catch (err) {
      mapPortalError(err);
    }
  },
  rejectInvalidScopeParams,
);

packingRouter.openapi(upsertCampItemRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  try {
    const item = await upsertPackingCampItem(orgId, c.req.valid("json"));
    return c.json(item, 200);
  } catch (err) {
    mapPortalError(err);
  }
});

packingRouter.openapi(createCampCategoryRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  try {
    await createPackingCategory(orgId, c.req.valid("json"));
    return c.json({ ok: true as const }, 201);
  } catch (err) {
    mapPortalError(err);
  }
});

packingRouter.openapi(updateCampCategoryRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  try {
    await updatePackingCategory(orgId, c.req.valid("param").id, c.req.valid("json"));
    return c.json({ ok: true as const }, 200);
  } catch (err) {
    mapPortalError(err);
  }
});

packingRouter.openapi(deleteCampCategoryRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  try {
    await deletePackingCategory(orgId, c.req.valid("param").id);
    return c.json({ ok: true as const }, 200);
  } catch (err) {
    mapPortalError(err);
  }
});

packingRouter.openapi(deleteCampItemRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  requireAdminMember(c);
  try {
    await deletePackingCampItemBySlug(orgId, c.req.valid("json").slug);
    return c.json({ ok: true as const }, 200);
  } catch (err) {
    mapPortalError(err);
  }
});

packingRouter.openapi(
  listRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:read");
    const member = requireMember(c);
    const { supabaseUserId } = member;
    const { year, eventId, shelter } = c.req.valid("query");
    const { year: resolvedYear, shelterScope } = await packingScope(
      orgId,
      { year, eventId },
      memberDraftVisibility(member, eventId),
    );
    const items = await getResolvedPackingList({ supabaseUserId, orgId, year: resolvedYear, shelterScope, shelter });
    return c.json({ items, year: resolvedYear }, 200);
  },
  rejectInvalidScopeParams,
);

packingRouter.openapi(
  setStatusRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    const { supabaseUserId } = member;
    const { slug, status, year, eventId, shelter } = c.req.valid("json");
    // A status change is a write, so an archived event is read-only (403), as on unpack-all.
    const { year: resolvedYear, shelterScope } = await packingScope(
      orgId,
      { year, eventId },
      { ...memberDraftVisibility(member, eventId), access: "write" },
    );
    // `setPackingItemStatus` upserts whatever slug it is handed — it carries no FK and
    // no org check. Unvalidated, that writes orphan rows for any typo, and for a
    // synthetic `camp:<uuid>` slug it would let a member holding one camp's key set
    // status against another camp's layer item. Check the slug resolves in *this*
    // caller's list first, the same guard the portal route applies.
    // `shelter` has to travel with the write: the resolver filters base items by
    // shelter, so validating without the caller's override resolves their *assigned*
    // shelter instead and rejects an item they are legitimately looking at.
    if (!(await isKnownPackingSlug({ supabaseUserId, orgId, year: resolvedYear, shelterScope, slug, shelter }))) {
      throw new ValidationError("Unknown packing item");
    }
    if (!(await setPackingItemStatus(supabaseUserId, slug, resolvedYear, status))) {
      throw new NotFoundError("Packing item");
    }
    return c.json({ ok: true as const }, 200);
  },
  rejectInvalidScopeParams,
);

packingRouter.openapi(
  unpackAllRoute,
  async (c) => {
    const { orgId } = requireApiScope(c, "members:write");
    const member = requireMember(c);
    const { supabaseUserId } = member;
    const { year, eventId } = c.req.valid("json");
    // A bulk reset must name its year. Falling back to the active year (as reads do) would let a
    // stale client unpack a year it never showed the member.
    if (year === undefined && !eventId) {
      throw new ValidationError("year or eventId is required", { year: "Required when eventId is not given" });
    }
    // A reset is a write: an archived event (or a year whose only event is archived) is read-only
    // (ADR-132), so it answers 403 EVENT_READ_ONLY like the portal action instead of resetting.
    const scope = await resolveOptionalEventStorageYear(
      orgId,
      { year, eventId },
      {
        access: "write",
        ...memberDraftVisibility(member, eventId),
      },
    );
    if (scope.year === undefined) throw new ValidationError("year or eventId is required");
    const result = await unpackAllForYear(supabaseUserId, scope.year);
    return c.json({ ok: true as const, year: scope.year, ...result }, 200);
  },
  rejectInvalidScopeParams,
);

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
