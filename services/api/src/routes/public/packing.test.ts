import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db", () => ({
  listPackingCatalogItems: vi.fn(async () => [
    { id: "c1", name: "Goggles", category: "Health", voteScore: 5, userVote: null },
  ]),
  voteOnCatalogItem: vi.fn(async () => undefined),
  createPersonalItem: vi.fn(async () => ({ id: "item-1" })),
  CONTAINER_TYPES: ["hdx_tote", "suitcase", "box", "bag", "other"],
  currentBmYear: vi.fn(() => 2026),
  listContainersWithCounts: vi.fn(async () => [
    { id: "bag-1", name: "Day bag", type: "bag", size: "20L", notes: "essentials", itemCount: 2 },
  ]),
  createContainer: vi.fn(async () => ({ id: "bag-new" })),
  updateContainer: vi.fn(async () => ({
    id: "bag-1",
    name: "Renamed",
    type: "bag",
    size: null,
    notes: "x",
  })),
  deleteContainer: vi.fn(async () => true),
  listPackingByPlacement: vi.fn(async () => [{ slug: "water/bottle", containerId: null }]),
  placePackingItem: vi.fn(async () => true),
  unpackPackingItem: vi.fn(async () => true),
  JOINABLE_PACKING_SOURCES: ["community"],
  PACKING_ITEM_STATUSES: ["have", "need", "nope", "packed", "camp_has"],
  listPackingSources: vi.fn(async () => [{ source: "community", joined: false }]),
  joinPackingSource: vi.fn(async () => undefined),
  leavePackingSource: vi.fn(async () => undefined),
  getResolvedPackingList: vi.fn(async () => [{ slug: "water/bottle", name: "Bottle" }]),
  setPackingItemStatus: vi.fn(async () => true),
}));

vi.mock("../../lib/public-account-auth", () => ({ getPublicAccount: vi.fn() }));

import {
  createContainer,
  createPersonalItem,
  deleteContainer,
  getResolvedPackingList,
  joinPackingSource,
  leavePackingSource,
  listContainersWithCounts,
  listPackingByPlacement,
  listPackingCatalogItems,
  listPackingSources,
  placePackingItem,
  setPackingItemStatus,
  unpackPackingItem,
  updateContainer,
  voteOnCatalogItem,
} from "@playa-os/db";

import { getPublicAccount } from "../../lib/public-account-auth";
import { publicPacking } from "./packing";

const USER_ID = "22222222-2222-4222-8222-222222222222";
const CATALOG_ID = "11111111-1111-4111-8111-111111111111";
const BAG_ID = "33333333-3333-4333-8333-333333333333";

function authed() {
  vi.mocked(getPublicAccount).mockResolvedValue({
    account: { supabaseUserId: USER_ID, email: null },
    error: null,
  });
}
function unauthed() {
  vi.mocked(getPublicAccount).mockResolvedValue({
    account: null,
    error: "Missing or invalid authorization header",
    status: 401,
  });
}

function post(path: string, body: unknown) {
  return publicPacking.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer pk_user_x" },
    body: JSON.stringify(body),
  });
}

function patch(path: string, body: unknown) {
  return publicPacking.request(path, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer pk_user_x" },
    body: JSON.stringify(body),
  });
}

function del(path: string, body?: unknown) {
  return publicPacking.request(path, {
    method: "DELETE",
    headers: { "Content-Type": "application/json", Authorization: "Bearer pk_user_x" },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function put(path: string, body: unknown) {
  return publicPacking.request(path, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: "Bearer pk_user_x" },
    body: JSON.stringify(body),
  });
}

describe("public packing endpoint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /catalog lists catalog items anonymously", async () => {
    const res = await publicPacking.request("/catalog");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: Array<{ id: string }> };
    expect(body.items).toHaveLength(1);
    expect(vi.mocked(listPackingCatalogItems)).toHaveBeenCalledWith({ category: undefined });
  });

  it("GET /catalog passes the category filter through", async () => {
    await publicPacking.request("/catalog?category=Health");
    expect(vi.mocked(listPackingCatalogItems)).toHaveBeenCalledWith({ category: "Health" });
  });

  it("POST /catalog/vote records a vote for a signed-in account (201)", async () => {
    authed();
    const res = await post("/catalog/vote", { catalogItemId: CATALOG_ID, value: 1 });
    expect(res.status).toBe(201);
    expect((await res.json()).ok).toBe(true);
    expect(vi.mocked(voteOnCatalogItem)).toHaveBeenCalledWith(USER_ID, CATALOG_ID, 1);
  });

  it("POST /catalog/vote 401 without auth", async () => {
    unauthed();
    const res = await post("/catalog/vote", { catalogItemId: CATALOG_ID, value: -1 });
    expect(res.status).toBe(401);
    expect(vi.mocked(voteOnCatalogItem)).not.toHaveBeenCalled();
  });

  it("POST /catalog/vote 400 on a non-UUID id", async () => {
    authed();
    const res = await post("/catalog/vote", { catalogItemId: "nope", value: 1 });
    expect(res.status).toBe(400);
    expect(vi.mocked(voteOnCatalogItem)).not.toHaveBeenCalled();
  });

  it("POST /catalog/vote 400 on an out-of-range value", async () => {
    authed();
    const res = await post("/catalog/vote", { catalogItemId: CATALOG_ID, value: 2 });
    expect(res.status).toBe(400);
    expect(vi.mocked(voteOnCatalogItem)).not.toHaveBeenCalled();
  });

  it("POST /items adds a personal item for a signed-in account (201)", async () => {
    authed();
    const res = await post("/items", { name: "Tent", category: "Shelter", qty: 2 });
    expect(res.status).toBe(201);
    expect((await res.json()).id).toBe("item-1");
    expect(vi.mocked(createPersonalItem)).toHaveBeenCalledWith(USER_ID, {
      name: "Tent",
      category: "Shelter",
      qty: 2,
    });
  });

  it("POST /items 401 without auth", async () => {
    unauthed();
    const res = await post("/items", { name: "Tent", category: "Shelter" });
    expect(res.status).toBe(401);
    expect(vi.mocked(createPersonalItem)).not.toHaveBeenCalled();
  });

  it("POST /items 400 on an empty name", async () => {
    authed();
    const res = await post("/items", { name: "", category: "Shelter" });
    expect(res.status).toBe(400);
    expect(vi.mocked(createPersonalItem)).not.toHaveBeenCalled();
  });

  it("GET /containers lists containers with description mapped from notes", async () => {
    authed();
    const res = await publicPacking.request("/containers", {
      headers: { Authorization: "Bearer pk_user_x" },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { containers: Array<{ description: string | null }> };
    expect(body.containers[0]?.description).toBe("essentials");
    expect(vi.mocked(listContainersWithCounts)).toHaveBeenCalledWith(USER_ID, 2026);
  });

  it("POST /containers creates a container (201)", async () => {
    authed();
    const res = await post("/containers", { name: "Tote", type: "hdx_tote", description: "dusty" });
    expect(res.status).toBe(201);
    expect(vi.mocked(createContainer)).toHaveBeenCalledWith(USER_ID, {
      name: "Tote",
      type: "hdx_tote",
      size: undefined,
      notes: "dusty",
    });
  });

  it("PATCH /containers/:id updates fields", async () => {
    authed();
    const res = await patch(`/containers/${BAG_ID}`, { name: "Renamed", description: "x" });
    expect(res.status).toBe(200);
    expect(vi.mocked(updateContainer)).toHaveBeenCalledWith(USER_ID, BAG_ID, {
      name: "Renamed",
      type: undefined,
      size: undefined,
      notes: "x",
    });
  });

  it("DELETE /containers/:id removes the container", async () => {
    authed();
    const res = await del(`/containers/${BAG_ID}`);
    expect(res.status).toBe(200);
    expect(vi.mocked(deleteContainer)).toHaveBeenCalledWith(USER_ID, BAG_ID);
  });

  it("PUT /placements packs an item", async () => {
    authed();
    const res = await put("/placements", { slug: "water/bottle", containerId: BAG_ID });
    expect(res.status).toBe(200);
    expect(vi.mocked(placePackingItem)).toHaveBeenCalledWith(USER_ID, {
      slug: "water/bottle",
      containerId: BAG_ID,
    });
  });

  it("PUT /placements returns 404 when the write was skipped", async () => {
    authed();
    vi.mocked(placePackingItem).mockResolvedValueOnce(false);
    const res = await put("/placements", { slug: "water/bottle", containerId: BAG_ID });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ error: "Packing item not found" });
  });

  it("DELETE /placements unpacks an item", async () => {
    authed();
    const res = await del("/placements", { slug: "water/bottle" });
    expect(res.status).toBe(200);
    expect(vi.mocked(unpackPackingItem)).toHaveBeenCalledWith(USER_ID, { slug: "water/bottle" });
  });

  it("GET /sources lists joinable packing sources (PLA-1112)", async () => {
    authed();
    const res = await publicPacking.request("/sources", { headers: { Authorization: "Bearer pk_user_x" } });
    expect(res.status).toBe(200);
    expect(vi.mocked(listPackingSources)).toHaveBeenCalledWith(USER_ID);
  });

  it("POST /sources/join and /leave require a joinable source", async () => {
    authed();
    const bad = await post("/sources/join", { source: "curated" });
    expect(bad.status).toBe(400);
    const join = await post("/sources/join", { source: "community" });
    expect(join.status).toBe(200);
    expect(vi.mocked(joinPackingSource)).toHaveBeenCalledWith(USER_ID, "community");
    const leave = await post("/sources/leave", { source: "community" });
    expect(leave.status).toBe(200);
    expect(vi.mocked(leavePackingSource)).toHaveBeenCalledWith(USER_ID, "community");
  });

  it("GET /mine returns the resolved packing list", async () => {
    authed();
    const res = await publicPacking.request("/mine?year=2026&shelter=tent", {
      headers: { Authorization: "Bearer pk_user_x" },
    });
    expect(res.status).toBe(200);
    expect(vi.mocked(getResolvedPackingList)).toHaveBeenCalledWith({
      supabaseUserId: USER_ID,
      year: 2026,
      // No camp: no assignment read, the explicit shelter still filters (playa-0i3qp.11.5.12).
      shelterScope: { kind: "none" },
      shelter: "tent",
    });
  });

  it("POST /items/status sets have/need/nope/packed/camp_has", async () => {
    authed();
    const res = await post("/items/status", { slug: "water/bottle", status: "packed", year: 2026 });
    expect(res.status).toBe(200);
    expect(vi.mocked(setPackingItemStatus)).toHaveBeenCalledWith(USER_ID, "water/bottle", 2026, "packed");
  });

  it("POST /items/status returns 404 when the write was skipped", async () => {
    authed();
    vi.mocked(setPackingItemStatus).mockResolvedValueOnce(false);
    const res = await post("/items/status", { slug: "water/bottle", status: "packed", year: 2026 });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ error: "Packing item not found" });
  });

  it("POST /items/status returns Invalid payload when body fails schema", async () => {
    authed();
    const res = await post("/items/status", { slug: "", status: "packed" });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ error: "Invalid payload" });
    expect(vi.mocked(setPackingItemStatus)).not.toHaveBeenCalled();
  });

  it("GET /placements?filter=unpacked lists unpacked items", async () => {
    authed();
    const res = await publicPacking.request("/placements?filter=unpacked", {
      headers: { Authorization: "Bearer pk_user_x" },
    });
    expect(res.status).toBe(200);
    expect(vi.mocked(listPackingByPlacement)).toHaveBeenCalledWith({
      supabaseUserId: USER_ID,
      year: 2026,
      filter: "unpacked",
      containerId: undefined,
    });
  });
});
