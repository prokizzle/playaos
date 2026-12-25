import { OpenAPIHono } from "@hono/zod-openapi";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  year: vi.fn(),
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  resolve: vi.fn(),
  known: vi.fn(),
  place: vi.fn(),
  unpack: vi.fn(),
}));
vi.mock("@playa-os/db", () => ({
  listContainersWithCounts: mocks.list,
  createContainer: mocks.create,
  updateContainer: mocks.update,
  deleteContainer: mocks.remove,
  getResolvedPackingList: mocks.resolve,
  placePackingItem: mocks.place,
  unpackPackingItem: mocks.unpack,
  currentBmYear: () => 2026,
  PackingContainerNotFoundError: class extends Error {},
}));
// The configured camp year (null: none configured), read through services/api's configuredCampYear.
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({
  getActiveYear: async (orgId: string) => {
    const year = await mocks.year(orgId);
    return year === null ? null : { year };
  },
}));
vi.mock("@playa-os/portal-data/queries/packing", () => ({ isKnownPackingSlug: mocks.known }));

import { errorHandler } from "../../middleware/error-handler";
import { registerPackingOrganizerRoutes } from "./packing-organizer";

const ID = "33333333-3333-4333-8333-333333333333";
const SUB = "11111111-1111-4111-8111-111111111111";
let scope = "members:write";
let status = "active";
let token = true;
function request(path: string, method = "GET", body?: unknown) {
  const app = new OpenAPIHono();
  app.onError(errorHandler);
  app.use("*", async (c, next) => {
    c.set("apiKey", { orgId: "camp-a", scopes: [scope as "members:write"], keyId: "key", rateLimitPerMinute: null });
    if (token) c.set("member", { supabaseUserId: SUB, profileId: "profile", role: "member", status, email: null });
    await next();
  });
  registerPackingOrganizerRoutes(app);
  return app.request(path, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.year.mockResolvedValue(2027);
  scope = "members:write";
  status = "active";
  token = true;
  mocks.list.mockResolvedValue([{ id: ID, name: "Bin", type: "other", size: null, notes: "kit", itemCount: 0 }]);
  mocks.create.mockResolvedValue({ id: ID });
  mocks.known.mockResolvedValue(true);
  mocks.place.mockResolvedValue(true);
  mocks.unpack.mockResolvedValue(true);
  mocks.remove.mockResolvedValue(true);
});
it("lists account-owned empty containers for the requested year and maps description", async () => {
  scope = "members:read";
  const res = await request("/packing/containers?year=2027");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    year: 2027,
    containers: [{ id: ID, name: "Bin", type: "other", size: null, description: "kit", itemCount: 0 }],
  });
  expect(mocks.list).toHaveBeenCalledWith(SUB, 2027);
});
it("creates under verified account identity and maps description to notes", async () => {
  const res = await request("/packing/containers", "POST", {
    name: "Tote",
    description: "Tools",
    type: "box",
    year: 2027,
  });
  expect(res.status).toBe(201);
  expect(mocks.create).toHaveBeenCalledWith(SUB, { name: "Tote", type: "box", notes: "Tools" });
});
it("rejects client subject identifiers and missing write year", async () => {
  expect(
    (await request("/packing/containers", "POST", { name: "Bin", year: 2027, supabaseUserId: "foreign" })).status,
  ).toBe(400);
  expect((await request("/packing/placements", "PUT", { slug: "tools/hammer", containerId: ID })).status).toBe(400);
  expect(mocks.create).not.toHaveBeenCalled();
  expect(mocks.place).not.toHaveBeenCalled();
});
it.each(["PATCH", "DELETE"])("returns 404 for foreign container %s", async (method) => {
  mocks.list.mockResolvedValue([]);
  const res = await request(
    `/packing/containers/${ID}${method === "DELETE" ? "?year=2027" : ""}`,
    method,
    method === "PATCH" ? { name: "Hijack", year: 2027 } : undefined,
  );
  expect(res.status).toBe(404);
  expect(mocks.update).not.toHaveBeenCalled();
  expect(mocks.remove).not.toHaveBeenCalled();
});
it("maps an update race to 404", async () => {
  mocks.update.mockResolvedValue(null);
  expect((await request(`/packing/containers/${ID}`, "PATCH", { name: "New", year: 2027 })).status).toBe(404);
});
it("deletes through the transactional domain helper", async () => {
  expect((await request(`/packing/containers/${ID}?year=2027`, "DELETE")).status).toBe(200);
  expect(mocks.remove).toHaveBeenCalledWith(SUB, ID);
});
it("resolves placement listing with the current org, year and shelter", async () => {
  scope = "members:read";
  mocks.resolve.mockResolvedValue([
    { slug: "camp:item", containerId: ID },
    { slug: "base/item", containerId: null },
  ]);
  const res = await request(`/packing/placements?year=2027&shelter=yurt&filter=packed&containerId=${ID}`);
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ year: 2027, total: 1, items: [{ slug: "camp:item", containerId: ID }] });
  // No eventId on these routes: no assignment read, the explicit shelter still filters (playa-0i3qp.11.5.12).
  expect(mocks.resolve).toHaveBeenCalledWith({
    supabaseUserId: SUB,
    orgId: "camp-a",
    year: 2027,
    shelterScope: { kind: "none" },
    shelter: "yurt",
  });
});
it("lists unpacked items and refuses foreign container filters", async () => {
  scope = "members:read";
  mocks.resolve.mockResolvedValue([
    { slug: "one", containerId: ID },
    { slug: "two", containerId: null },
  ]);
  expect(await (await request("/packing/placements?year=2027&filter=unpacked")).json()).toMatchObject({
    total: 1,
    items: [{ slug: "two" }],
  });
  mocks.list.mockResolvedValue([]);
  expect((await request(`/packing/placements?year=2027&containerId=${ID}`)).status).toBe(404);
});
it("validates slug in the current org and carries explicit year/shelter", async () => {
  const body = { slug: "shelter/item", containerId: ID, year: 2027, shelter: "yurt" };
  expect((await request("/packing/placements", "PUT", body)).status).toBe(200);
  expect(mocks.known).toHaveBeenCalledWith({
    supabaseUserId: SUB,
    orgId: "camp-a",
    year: 2027,
    shelterScope: { kind: "none" },
    slug: body.slug,
    shelter: "yurt",
  });
  expect(mocks.place).toHaveBeenCalledWith(SUB, { slug: body.slug, containerId: ID, year: 2027 });
  mocks.known.mockResolvedValue(false);
  expect((await request("/packing/placements", "PUT", body)).status).toBe(400);
  expect(mocks.place).toHaveBeenCalledTimes(1);
});
it("refuses a foreign destination before placement", async () => {
  mocks.list.mockResolvedValue([]);
  expect(
    (await request("/packing/placements", "PUT", { slug: "tools/hammer", containerId: ID, year: 2027 })).status,
  ).toBe(404);
  expect(mocks.place).not.toHaveBeenCalled();
});
it("unpacks via the status-consistent domain helper and reports a missing placement", async () => {
  expect((await request("/packing/placements", "DELETE", { slug: "tools/hammer", year: 2027 })).status).toBe(200);
  expect(mocks.unpack).toHaveBeenCalledWith(SUB, { slug: "tools/hammer", year: 2027 });
  mocks.unpack.mockResolvedValue(false);
  expect((await request("/packing/placements", "DELETE", { slug: "tools/hammer", year: 2027 })).status).toBe(404);
});
it("fails closed on missing identity, inactive membership, or wrong scope", async () => {
  token = false;
  expect((await request("/packing/containers", "POST", { name: "Bin", year: 2027 })).status).toBe(401);
  token = true;
  status = "inactive";
  expect((await request("/packing/containers", "POST", { name: "Bin", year: 2027 })).status).toBe(403);
  status = "active";
  scope = "members:read";
  expect((await request("/packing/containers", "POST", { name: "Bin", year: 2027 })).status).toBe(403);
  expect(mocks.create).not.toHaveBeenCalled();
});
it("rejects malformed UUIDs and invalid years", async () => {
  expect((await request("/packing/containers/not-uuid?year=2027", "DELETE")).status).toBe(400);
  expect((await request("/packing/placements", "PUT", { slug: "x", containerId: ID, year: 1 })).status).toBe(400);
});
it("maps transactional container ownership races to 404", async () => {
  const { PackingContainerNotFoundError } = await import("@playa-os/db");
  mocks.place.mockRejectedValue(new PackingContainerNotFoundError());
  expect(
    (await request("/packing/placements", "PUT", { slug: "tools/hammer", containerId: ID, year: 2027 })).status,
  ).toBe(404);
});
it("returns a patched container with description and the requested year's count", async () => {
  mocks.update.mockResolvedValue({ id: ID, name: "Updated", type: "other", size: null, notes: null });
  const res = await request(`/packing/containers/${ID}`, "PATCH", { name: "Updated", description: null, year: 2027 });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    id: ID,
    name: "Updated",
    type: "other",
    size: null,
    description: null,
    itemCount: 0,
  });
  expect(mocks.update).toHaveBeenCalledWith(SUB, ID, { name: "Updated", notes: null });
});
it("reports concurrent packing item deletion instead of claiming placement success", async () => {
  mocks.place.mockResolvedValue(false);
  expect(
    (await request("/packing/placements", "PUT", { slug: "tools/hammer", containerId: ID, year: 2027 })).status,
  ).toBe(404);
});

afterEach(() => {
  vi.useRealTimers();
});
it("answers 400 for unscoped containers and placements with no configured camp year (playa-0i3qp.11.5.8)", async () => {
  // Before: the server clock's year (here 2031). Now: 400, and no container or list read.
  vi.useFakeTimers({ now: new Date("2031-06-01T12:00:00Z"), toFake: ["Date"] });
  scope = "members:read";
  mocks.year.mockResolvedValue(null);
  for (const path of ["/packing/containers", "/packing/placements"]) {
    const res = await request(path);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: "VALIDATION" });
  }
  expect(mocks.list).not.toHaveBeenCalled();
  expect(mocks.resolve).not.toHaveBeenCalled();
});
it("defaults container counts and placement resolution to the camp active year", async () => {
  scope = "members:read";
  mocks.resolve.mockResolvedValue([]);
  const containers = await request("/packing/containers");
  expect(containers.status).toBe(200);
  expect(await containers.json()).toMatchObject({ year: 2027 });
  expect(mocks.list).toHaveBeenCalledWith(SUB, 2027);
  const placements = await request("/packing/placements");
  expect(placements.status).toBe(200);
  expect(await placements.json()).toMatchObject({ year: 2027 });
  expect(mocks.resolve).toHaveBeenCalledWith(expect.objectContaining({ orgId: "camp-a", year: 2027 }));
  expect(mocks.year).toHaveBeenCalledWith("camp-a");
});
