import { createRoute, type OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createContainer,
  deleteContainer,
  getResolvedPackingList,
  listContainersWithCounts,
  PackingContainerNotFoundError,
  placePackingItem,
  unpackPackingItem,
  updateContainer,
} from "@playa-os/db";
import { statusCountsAgainstMemberCap } from "@playa-os/db/plan-limits";
import { isKnownPackingSlug } from "@playa-os/portal-data/queries/packing";
import type { Context } from "hono";

import { ForbiddenError, NotFoundError, ValidationError } from "../../lib/errors";
import { requireConfiguredCampYear } from "../../lib/event-scope";
import { requireApiScope } from "../../middleware/api-key-auth";
import { requireMember } from "../../middleware/member-auth";
import { rateLimit429 } from "./shared/rate-limit-response";

const yearSchema = z.number().int().min(2000).max(2200);
const queryYear = z.coerce.number().int().min(2000).max(2200);
const idParams = z.object({ id: z.string().uuid() });
const errorSchema = z.object({ error: z.string(), code: z.string() });
const okSchema = z.object({ ok: z.literal(true) });
const containerSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    type: z.string(),
    size: z.string().nullable(),
    description: z.string().nullable(),
    itemCount: z.number().int(),
  })
  .openapi("PackingContainer");
const containerInput = z.object({
  name: z.string().trim().min(1).max(200),
  type: z.enum(["hdx_tote", "suitcase", "box", "bag", "other"]).optional(),
  size: z.string().max(200).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
});
const itemSchema = z.object({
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
  memberNotes: z.string().nullable(),
  containerId: z.string().nullable(),
  containerName: z.string().nullable(),
});
const slugInput = z.object({ slug: z.string().min(1).max(200), year: yearSchema, shelter: z.string().optional() });
const common = {
  tags: ["Packing"],
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    400: { content: { "application/json": { schema: errorSchema } }, description: "Invalid input or unknown slug" },
    401: { content: { "application/json": { schema: errorSchema } }, description: "Member token required" },
    403: {
      content: { "application/json": { schema: errorSchema } },
      description: "Scope or active membership required",
    },
    404: {
      content: { "application/json": { schema: errorSchema } },
      description: "Owned container or placement not found",
    },
    429: rateLimit429(errorSchema),
  },
};

function actor(c: Context, write: boolean) {
  const { orgId } = requireApiScope(c, write ? "members:write" : "members:read");
  const member = requireMember(c);
  if (!statusCountsAgainstMemberCap(member.status ?? "")) throw new ForbiddenError("Active membership required");
  return { orgId, supabaseUserId: member.supabaseUserId };
}

/**
 * The organizer routes take a `year` but no `eventId`, so they cannot name one event: the shelter
 * filter reads no assignment and uses the explicit `shelter` or the account preference
 * (playa-0i3qp.11.5.12).
 */
const ORGANIZER_SHELTER_SCOPE = { kind: "none" } as const;

async function ownedContainer(supabaseUserId: string, id: string, year: number) {
  const containers = await listContainersWithCounts(supabaseUserId, year);
  const row = containers.find((container) => container.id === id);
  if (!row) throw new NotFoundError("Container");
  return row;
}

/** Register after packingRouter's existing withApiKeyAndMember middleware. */
export function registerPackingOrganizerRoutes(router: OpenAPIHono): void {
  router.openapi(
    createRoute({
      ...common,
      method: "get",
      path: "/packing/containers",
      summary: "List account-owned containers",
      description:
        "Containers are account-global, including empty containers; the requested year filters item counts only.",
      request: { query: z.object({ year: queryYear.optional() }).strict() },
      responses: {
        ...common.responses,
        200: {
          description: "Account containers",
          content: {
            "application/json": { schema: z.object({ containers: z.array(containerSchema), year: yearSchema }) },
          },
        },
      },
    }),
    async (c) => {
      const { supabaseUserId, orgId } = actor(c, false);
      const year = c.req.valid("query").year ?? (await requireConfiguredCampYear(orgId));
      const rows = await listContainersWithCounts(supabaseUserId, year);
      const containers = rows.map(({ notes, ...row }) => ({ ...row, description: notes }));
      return c.json({ containers, year }, 200);
    },
  );

  router.openapi(
    createRoute({
      ...common,
      method: "post",
      path: "/packing/containers",
      summary: "Create an account-owned container",
      request: {
        body: { content: { "application/json": { schema: containerInput.extend({ year: yearSchema }).strict() } } },
      },
      responses: {
        ...common.responses,
        201: {
          description: "Created",
          content: { "application/json": { schema: z.object({ id: z.string().uuid() }) } },
        },
      },
    }),
    async (c) => {
      const { supabaseUserId } = actor(c, true);
      const { year: _year, description, ...input } = c.req.valid("json");
      return c.json(
        await createContainer(supabaseUserId, {
          ...input,
          ...(description === undefined ? {} : { notes: description }),
        }),
        201,
      );
    },
  );

  router.openapi(
    createRoute({
      ...common,
      method: "patch",
      path: "/packing/containers/{id}",
      summary: "Update an owned container",
      request: {
        params: idParams,
        body: {
          content: { "application/json": { schema: containerInput.partial().extend({ year: yearSchema }).strict() } },
        },
      },
      responses: {
        ...common.responses,
        200: { description: "Updated container", content: { "application/json": { schema: containerSchema } } },
      },
    }),
    async (c) => {
      const { supabaseUserId } = actor(c, true);
      const { id } = c.req.valid("param");
      const { year, description, ...input } = c.req.valid("json");
      const owned = await ownedContainer(supabaseUserId, id, year);
      const row = await updateContainer(supabaseUserId, id, {
        ...input,
        ...(description === undefined ? {} : { notes: description }),
      });
      if (!row) throw new NotFoundError("Container");
      const { notes, ...data } = row;
      return c.json({ ...data, description: notes, itemCount: owned.itemCount }, 200);
    },
  );

  router.openapi(
    createRoute({
      ...common,
      method: "delete",
      path: "/packing/containers/{id}",
      summary: "Delete an owned container",
      description:
        "Deletes the year-independent container and restores placed items to have across every placement year.",
      request: { params: idParams, query: z.object({ year: queryYear }).strict() },
      responses: {
        ...common.responses,
        200: { description: "Deleted", content: { "application/json": { schema: okSchema } } },
      },
    }),
    async (c) => {
      const { supabaseUserId } = actor(c, true);
      const { id } = c.req.valid("param");
      await ownedContainer(supabaseUserId, id, c.req.valid("query").year);
      if (!(await deleteContainer(supabaseUserId, id))) throw new NotFoundError("Container");
      return c.json({ ok: true as const }, 200);
    },
  );

  router.openapi(
    createRoute({
      ...common,
      method: "get",
      path: "/packing/placements",
      summary: "List composed packing items by placement",
      request: {
        query: z
          .object({
            year: queryYear.optional(),
            shelter: z.string().optional(),
            filter: z.enum(["packed", "unpacked"]).optional(),
            containerId: z.string().uuid().optional(),
          })
          .strict(),
      },
      responses: {
        ...common.responses,
        200: {
          description: "Filtered resolved items",
          content: {
            "application/json": {
              schema: z.object({ items: z.array(itemSchema), year: yearSchema, total: z.number().int() }),
            },
          },
        },
      },
    }),
    async (c) => {
      const { supabaseUserId, orgId } = actor(c, false);
      const { year: requestedYear, shelter, filter, containerId } = c.req.valid("query");
      const year = requestedYear ?? (await requireConfiguredCampYear(orgId));
      if (containerId) await ownedContainer(supabaseUserId, containerId, year);
      const resolved = await getResolvedPackingList({
        supabaseUserId,
        orgId,
        year,
        shelterScope: ORGANIZER_SHELTER_SCOPE,
        shelter,
      });
      const items = resolved.filter((item) => {
        if (containerId !== undefined && item.containerId !== containerId) return false;
        if (filter === "packed" && item.containerId === null) return false;
        if (filter === "unpacked" && item.containerId !== null) return false;
        return true;
      });
      return c.json({ items, year, total: items.length }, 200);
    },
  );

  router.openapi(
    createRoute({
      ...common,
      method: "put",
      path: "/packing/placements",
      summary: "Place or move an item and mark packed",
      request: {
        body: {
          content: { "application/json": { schema: slugInput.extend({ containerId: z.string().uuid() }).strict() } },
        },
      },
      responses: {
        ...common.responses,
        200: { description: "Placed", content: { "application/json": { schema: okSchema } } },
      },
    }),
    async (c) => {
      const { supabaseUserId, orgId } = actor(c, true);
      const { slug, year, shelter, containerId } = c.req.valid("json");
      if (
        !(await isKnownPackingSlug({
          supabaseUserId,
          orgId,
          year,
          shelterScope: ORGANIZER_SHELTER_SCOPE,
          slug,
          shelter,
        }))
      )
        throw new ValidationError("Unknown packing item");
      await ownedContainer(supabaseUserId, containerId, year);
      try {
        if (!(await placePackingItem(supabaseUserId, { slug, year, containerId })))
          throw new NotFoundError("Packing item");
      } catch (error) {
        if (error instanceof PackingContainerNotFoundError) throw new NotFoundError("Container");
        throw error;
      }
      return c.json({ ok: true as const }, 200);
    },
  );

  router.openapi(
    createRoute({
      ...common,
      method: "delete",
      path: "/packing/placements",
      summary: "Unpack an item and restore have status",
      request: { body: { content: { "application/json": { schema: slugInput.strict() } } } },
      responses: {
        ...common.responses,
        200: { description: "Unpacked", content: { "application/json": { schema: okSchema } } },
      },
    }),
    async (c) => {
      const { supabaseUserId, orgId } = actor(c, true);
      const { slug, year, shelter } = c.req.valid("json");
      if (
        !(await isKnownPackingSlug({
          supabaseUserId,
          orgId,
          year,
          shelterScope: ORGANIZER_SHELTER_SCOPE,
          slug,
          shelter,
        }))
      )
        throw new ValidationError("Unknown packing item");
      if (!(await unpackPackingItem(supabaseUserId, { slug, year }))) throw new NotFoundError("Packing placement");
      return c.json({ ok: true as const }, 200);
    },
  );
}
