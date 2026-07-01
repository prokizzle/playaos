import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db", () => ({
  listPackingCatalogItems: vi.fn(async () => [
    { id: "c1", name: "Goggles", category: "Health", voteScore: 5, userVote: null },
  ]),
  voteOnCatalogItem: vi.fn(async () => undefined),
  createPersonalItem: vi.fn(async () => ({ id: "item-1" })),
}));

vi.mock("../../lib/public-account-auth", () => ({ getPublicAccount: vi.fn() }));

import { createPersonalItem, listPackingCatalogItems, voteOnCatalogItem } from "@playa-os/db";

import { getPublicAccount } from "../../lib/public-account-auth";
import { publicPacking } from "./packing";

const USER_ID = "22222222-2222-4222-8222-222222222222";
const CATALOG_ID = "11111111-1111-4111-8111-111111111111";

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
});
