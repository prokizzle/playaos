import {
  CONTAINER_TYPES,
  createContainer,
  createPersonalItem,
  currentBmYear,
  deleteContainer,
  getResolvedPackingList,
  JOINABLE_PACKING_SOURCES,
  joinPackingSource,
  leavePackingSource,
  listContainersWithCounts,
  listPackingByPlacement,
  listPackingCatalogItems,
  listPackingSources,
  PACKING_ITEM_STATUSES,
  placePackingItem,
  setPackingItemStatus,
  unpackPackingItem,
  updateContainer,
  voteOnCatalogItem,
} from "@playa-os/db";
import { Hono } from "hono";
import { z } from "zod";

import { getPublicAccount } from "../../lib/public-account-auth";

/**
 * Public packing catalog + personal items + containers/placements (M6.8 + ADR-074),
 * served at /api/public/packing.
 *   GET  /catalog       — anonymous browse of the crowdsourced catalog (vote score desc)
 *   POST /catalog/vote  — up/down-vote a catalog item (signed-in public account)
 *   POST /items         — add an item to your personal packing list (signed-in)
 *   GET/POST /containers, PATCH/DELETE /containers/:id
 *   GET/PUT/DELETE /placements — pack / unpack / list by placement
 *
 * Writes require a Supabase JWT or a personal pk_user_* key; the IP rate limit on
 * the parent public router applies.
 */
export const publicPacking = new Hono();

const containerTypeSchema = z.enum(CONTAINER_TYPES);

publicPacking.get("/catalog", async (c) => {
  const category = c.req.query("category") || undefined;
  const items = await listPackingCatalogItems({ category });
  return c.json({ items });
});

const voteSchema = z.object({
  catalogItemId: z.string().uuid(),
  value: z.union([z.literal(1), z.literal(-1)]),
});

publicPacking.post("/catalog/vote", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const parsed = voteSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid vote", issues: parsed.error.issues }, 400);
  }

  await voteOnCatalogItem(auth.account.supabaseUserId, parsed.data.catalogItemId, parsed.data.value);
  return c.json({ ok: true }, 201);
});

const addItemSchema = z.object({
  name: z.string().min(1).max(120),
  category: z.string().min(1).max(60),
  qty: z.number().int().min(1).optional(),
});

publicPacking.post("/items", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const parsed = addItemSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid item", issues: parsed.error.issues }, 400);
  }

  const { id } = await createPersonalItem(auth.account.supabaseUserId, parsed.data);
  return c.json({ id }, 201);
});

const containerBodySchema = z.object({
  name: z.string().min(1).max(120),
  type: containerTypeSchema.optional(),
  size: z.string().max(80).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
});

const containerPatchSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  type: containerTypeSchema.optional(),
  size: z.string().max(80).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
});

publicPacking.get("/containers", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const yearRaw = c.req.query("year");
  const year = yearRaw ? Number(yearRaw) : currentBmYear();
  if (!Number.isInteger(year)) return c.json({ error: "Invalid year" }, 400);

  const containers = await listContainersWithCounts(auth.account.supabaseUserId, year);
  return c.json({
    containers: containers.map((row) => ({
      id: row.id,
      name: row.name,
      type: row.type,
      size: row.size,
      description: row.notes,
      itemCount: row.itemCount,
    })),
    year,
  });
});

publicPacking.post("/containers", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const parsed = containerBodySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid container", issues: parsed.error.issues }, 400);
  }

  const { id } = await createContainer(auth.account.supabaseUserId, {
    name: parsed.data.name,
    type: parsed.data.type,
    size: parsed.data.size,
    notes: parsed.data.description,
  });
  return c.json({ id }, 201);
});

publicPacking.patch("/containers/:id", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) return c.json({ error: "Invalid container id" }, 400);

  const parsed = containerPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid container", issues: parsed.error.issues }, 400);
  }

  const row = await updateContainer(auth.account.supabaseUserId, id, {
    name: parsed.data.name,
    type: parsed.data.type,
    size: parsed.data.size,
    notes: parsed.data.description,
  });
  if (!row) return c.json({ error: "Container not found" }, 404);
  return c.json({
    id: row.id,
    name: row.name,
    type: row.type,
    size: row.size,
    description: row.notes,
  });
});

publicPacking.delete("/containers/:id", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const id = c.req.param("id");
  if (!z.string().uuid().safeParse(id).success) return c.json({ error: "Invalid container id" }, 400);

  const ok = await deleteContainer(auth.account.supabaseUserId, id);
  if (!ok) return c.json({ error: "Container not found" }, 404);
  return c.json({ ok: true });
});

const placeSchema = z.object({
  slug: z.string().min(1).max(200),
  containerId: z.string().uuid(),
  year: z.number().int().optional(),
});

const unpackSchema = z.object({
  slug: z.string().min(1).max(200),
  year: z.number().int().optional(),
});

publicPacking.get("/placements", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const yearRaw = c.req.query("year");
  const year = yearRaw ? Number(yearRaw) : currentBmYear();
  if (!Number.isInteger(year)) return c.json({ error: "Invalid year" }, 400);

  const filterRaw = c.req.query("filter");
  const filter = filterRaw === "packed" || filterRaw === "unpacked" ? filterRaw : undefined;
  const containerId = c.req.query("containerId") || undefined;
  if (containerId && !z.string().uuid().safeParse(containerId).success) {
    return c.json({ error: "Invalid containerId" }, 400);
  }

  const items = await listPackingByPlacement({
    supabaseUserId: auth.account.supabaseUserId,
    year,
    filter,
    containerId,
  });
  return c.json({ items, year, total: items.length });
});

publicPacking.put("/placements", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const parsed = placeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid placement", issues: parsed.error.issues }, 400);
  }

  try {
    if (!(await placePackingItem(auth.account.supabaseUserId, parsed.data))) {
      return c.json({ error: "Packing item not found" }, 404);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to place item";
    if (message.includes("not found or not owned")) {
      return c.json({ error: message }, 404);
    }
    throw err;
  }
  return c.json({ ok: true });
});

publicPacking.delete("/placements", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const body = await c.req.json().catch(() => null);
  const fromQuery = {
    slug: c.req.query("slug"),
    year: c.req.query("year") ? Number(c.req.query("year")) : undefined,
  };
  const parsed = unpackSchema.safeParse(body ?? fromQuery);
  if (!parsed.success) {
    return c.json({ error: "Invalid unpack", issues: parsed.error.issues }, 400);
  }

  const ok = await unpackPackingItem(auth.account.supabaseUserId, parsed.data);
  if (!ok) return c.json({ error: "Placement not found" }, 404);
  return c.json({ ok: true });
});

const joinableSourceSchema = z.enum(JOINABLE_PACKING_SOURCES);
const packingStatusSchema = z.enum(PACKING_ITEM_STATUSES);

publicPacking.get("/sources", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);
  return c.json({ sources: await listPackingSources(auth.account.supabaseUserId) });
});

publicPacking.post("/sources/join", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);
  const parsed = z.object({ source: joinableSourceSchema }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid source", issues: parsed.error.issues }, 400);
  await joinPackingSource(auth.account.supabaseUserId, parsed.data.source);
  return c.json({ ok: true });
});

publicPacking.post("/sources/leave", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);
  const parsed = z.object({ source: joinableSourceSchema }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid source", issues: parsed.error.issues }, 400);
  await leavePackingSource(auth.account.supabaseUserId, parsed.data.source);
  return c.json({ ok: true });
});

publicPacking.get("/mine", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);
  const yearRaw = c.req.query("year");
  const year = yearRaw ? Number(yearRaw) : currentBmYear();
  if (!Number.isInteger(year)) return c.json({ error: "Invalid year" }, 400);
  const shelter = c.req.query("shelter") || undefined;
  const items = await getResolvedPackingList({
    supabaseUserId: auth.account.supabaseUserId,
    year,
    // No camp, so no event to read a shelter assignment from: explicit shelter or the account preference.
    shelterScope: { kind: "none" },
    shelter,
  });
  return c.json({ items, year });
});

publicPacking.post("/items/status", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);
  const parsed = z
    .object({
      slug: z.string().min(1),
      status: packingStatusSchema,
      year: z.number().int().optional(),
    })
    .safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid payload", issues: parsed.error.issues }, 400);
  const year = parsed.data.year ?? currentBmYear();
  if (!(await setPackingItemStatus(auth.account.supabaseUserId, parsed.data.slug, year, parsed.data.status))) {
    return c.json({ error: "Packing item not found" }, 404);
  }
  return c.json({ ok: true });
});
