import { McpServer } from "@modelcontextprotocol/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockCreateListing = vi.fn();
const mockVote = vi.fn();
const mockCreatePersonalItem = vi.fn();
const mockHidePackingItem = vi.fn();
const mockUnhidePackingItem = vi.fn();
const mockSetPackingItemStatus = vi.fn();
const mockJoinPackingSource = vi.fn();
const mockLeavePackingSource = vi.fn();
const mockGetResolvedPackingItem = vi.fn();
const mockCreateContainer = vi.fn();
const mockUpdateContainer = vi.fn();
const mockDeleteContainer = vi.fn();
const mockPlacePackingItem = vi.fn();
const mockUnpackPackingItem = vi.fn();
const mockToPackingItemCard = vi.fn((...args: unknown[]) => {
  const item = args[0] as {
    slug: string;
    name: string;
    category: string;
    notes: string | null;
    status: string | null;
    layer: string;
  };
  const year = args[1] as number;
  const extras = (args[2] as { hidden?: boolean } | undefined) ?? {};
  return {
    kind: "packing_item",
    slug: item.slug,
    name: item.name,
    category: item.category,
    notes: item.notes,
    status: item.status,
    year,
    layer: item.layer,
    ...(extras.hidden ? { hidden: true } : {}),
    actions: extras.hidden ? [] : ["have", "need", "nope", "packed", "camp_has", "hide"],
  };
});

vi.mock("@playa-os/db", () => ({
  currentBmYear: () => 2026,
  PACKING_ITEM_STATUSES: ["have", "need", "nope", "packed", "camp_has"],
  PACKING_ITEM_CARD_ACTIONS: ["have", "need", "nope", "packed", "camp_has", "hide"],
  JOINABLE_PACKING_SOURCES: ["community"],
  CONTAINER_TYPES: ["hdx_tote", "suitcase", "box", "bag", "other"],
  createListing: (...a: unknown[]) => mockCreateListing(...a),
  voteOnCatalogItem: (...a: unknown[]) => mockVote(...a),
  createPersonalItem: (...a: unknown[]) => mockCreatePersonalItem(...a),
  hidePackingItem: (...a: unknown[]) => mockHidePackingItem(...a),
  unhidePackingItem: (...a: unknown[]) => mockUnhidePackingItem(...a),
  setPackingItemStatus: (...a: unknown[]) => mockSetPackingItemStatus(...a),
  joinPackingSource: (...a: unknown[]) => mockJoinPackingSource(...a),
  leavePackingSource: (...a: unknown[]) => mockLeavePackingSource(...a),
  getResolvedPackingItem: (...a: unknown[]) => mockGetResolvedPackingItem(...a),
  toPackingItemCard: (...a: unknown[]) => mockToPackingItemCard(...a),
  createContainer: (...a: unknown[]) => mockCreateContainer(...a),
  updateContainer: (...a: unknown[]) => mockUpdateContainer(...a),
  deleteContainer: (...a: unknown[]) => mockDeleteContainer(...a),
  placePackingItem: (...a: unknown[]) => mockPlacePackingItem(...a),
  unpackPackingItem: (...a: unknown[]) => mockUnpackPackingItem(...a),
}));

import { __resetAccountWriteLimit, type ToolExtra } from "./account-auth";
import { registerPublicWriteTools } from "./public-write";

type ToolResult = {
  content: Array<{ text: string }>;
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
};

function makeServer(): McpServer {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerPublicWriteTools(server);
  return server;
}

function callTool(
  server: McpServer,
  name: string,
  args: Record<string, unknown>,
  extra: ToolExtra,
): Promise<ToolResult> {
  const handlers = (
    server as unknown as {
      _registeredTools: Record<string, { handler: (args: unknown, extra: unknown) => Promise<ToolResult> }>;
    }
  )._registeredTools;
  return handlers[name].handler(args, extra);
}

const AUTHED = {
  http: {
    authInfo: {
      scopes: ["public:write"],
      extra: {
        supabaseUserId: "11111111-1111-4111-8111-111111111111",
        email: "owner@example.com",
      },
    },
  },
};
const ANON = {};
const AUTHED_WITHOUT_EMAIL = {
  http: {
    authInfo: {
      scopes: ["public:write"],
      extra: {
        supabaseUserId: "11111111-1111-4111-8111-111111111111",
      },
    },
  },
};
/** A verified key that carries NO write scope (read-only). */
const READ_ONLY = {
  http: {
    authInfo: {
      scopes: ["public:read"],
      extra: {
        supabaseUserId: "11111111-1111-4111-8111-111111111111",
        email: "owner@example.com",
      },
    },
  },
};

const WRITE_TOOLS: Array<[string, Record<string, unknown>]> = [
  ["playaos_create_listing", { category: "free", title: "t", body: "b", replyEmail: "owner@example.com" }],
  ["playaos_vote_packing_item", { catalogItemId: "22222222-2222-4222-8222-222222222222", value: 1 }],
  ["playaos_add_packing_item", { name: "Tent", category: "shelter" }],
  ["playaos_set_packing_item_status", { slug: "water/reusable-water-bottle", status: "have" }],
  ["playaos_hide_packing_item", { slug: "water/reusable-water-bottle" }],
  ["playaos_unhide_packing_item", { slug: "water/reusable-water-bottle" }],
  ["playaos_join_packing_source", { source: "community" }],
  ["playaos_leave_packing_source", { source: "community" }],
  ["playaos_create_container", { name: "Day bag", type: "bag" }],
  ["playaos_update_container", { id: "33333333-3333-4333-8333-333333333333", name: "Night bag" }],
  ["playaos_delete_container", { id: "33333333-3333-4333-8333-333333333333" }],
  ["playaos_pack_item", { slug: "water/reusable-water-bottle", containerId: "33333333-3333-4333-8333-333333333333" }],
  ["playaos_unpack_item", { slug: "water/reusable-water-bottle" }],
];

describe("registerPublicWriteTools", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetAccountWriteLimit();
    mockUnpackPackingItem.mockResolvedValue(true);
    mockDeleteContainer.mockResolvedValue(true);
    mockUpdateContainer.mockResolvedValue({
      id: "33333333-3333-4333-8333-333333333333",
      name: "Night bag",
      type: "bag",
      size: null,
      notes: null,
    });
    mockCreateContainer.mockResolvedValue({ id: "c1" });
    mockPlacePackingItem.mockResolvedValue(true);
    mockGetResolvedPackingItem.mockResolvedValue({
      slug: "water/reusable-water-bottle",
      name: "Bottle",
      category: "Water",
      notes: null,
      status: "packed",
      layer: "global",
    });
  });

  it("create_listing errors (does not write) without a pk_user_ key", async () => {
    const r = await callTool(
      makeServer(),
      "playaos_create_listing",
      { category: "free", title: "t", body: "b", replyEmail: "a@b.com" },
      ANON,
    );
    expect(r.isError).toBe(true);
    expect(mockCreateListing).not.toHaveBeenCalled();
  });

  it("create_listing posts as the account when authed", async () => {
    mockCreateListing.mockResolvedValue({ id: "L1" });
    const r = await callTool(
      makeServer(),
      "playaos_create_listing",
      { category: "free", title: "Free bike", body: "Take it", replyEmail: "owner@example.com" },
      AUTHED,
    );
    expect(mockCreateListing).toHaveBeenCalledWith(
      { supabaseUserId: "11111111-1111-4111-8111-111111111111" },
      expect.objectContaining({ category: "free", title: "Free bike", replyEmail: "owner@example.com" }),
    );
    expect(r.isError).toBeFalsy();
  });

  it("create_listing accepts a reply email that matches the account case-insensitively", async () => {
    mockCreateListing.mockResolvedValue({ id: "L1" });
    const r = await callTool(
      makeServer(),
      "playaos_create_listing",
      { category: "free", title: "Free bike", body: "Take it", replyEmail: "OWNER@example.com" },
      AUTHED,
    );
    expect(r.isError).toBeFalsy();
    expect(mockCreateListing).toHaveBeenCalledWith(
      { supabaseUserId: "11111111-1111-4111-8111-111111111111" },
      expect.objectContaining({ replyEmail: "owner@example.com" }),
    );
  });

  it("create_listing rejects a reply email that differs from the API key owner", async () => {
    const r = await callTool(
      makeServer(),
      "playaos_create_listing",
      { category: "free", title: "Free bike", body: "Take it", replyEmail: "victim@example.com" },
      AUTHED,
    );

    expect(r.isError).toBe(true);
    expect(mockCreateListing).not.toHaveBeenCalled();
  });

  it("create_listing rejects when the API key owner has no email", async () => {
    const r = await callTool(
      makeServer(),
      "playaos_create_listing",
      { category: "free", title: "Free bike", body: "Take it", replyEmail: "owner@example.com" },
      AUTHED_WITHOUT_EMAIL,
    );

    expect(r.isError).toBe(true);
    expect(mockCreateListing).not.toHaveBeenCalled();
  });

  it("vote requires a key and otherwise votes as the account", async () => {
    const anon = await callTool(
      makeServer(),
      "playaos_vote_packing_item",
      { catalogItemId: "22222222-2222-4222-8222-222222222222", value: 1 },
      ANON,
    );
    expect(anon.isError).toBe(true);
    expect(mockVote).not.toHaveBeenCalled();

    mockVote.mockResolvedValue(undefined);
    await callTool(
      makeServer(),
      "playaos_vote_packing_item",
      { catalogItemId: "22222222-2222-4222-8222-222222222222", value: -1 },
      AUTHED,
    );
    expect(mockVote).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
      -1,
    );
  });

  it("add_packing_item requires a key and otherwise posts to the account's list (default qty 1)", async () => {
    const anon = await callTool(makeServer(), "playaos_add_packing_item", { name: "Tent", category: "shelter" }, ANON);
    expect(anon.isError).toBe(true);
    expect(mockCreatePersonalItem).not.toHaveBeenCalled();

    mockCreatePersonalItem.mockResolvedValue({ id: "I1" });
    mockGetResolvedPackingItem.mockResolvedValue({
      slug: "me:I1",
      name: "Tent",
      category: "shelter",
      notes: null,
      status: null,
      layer: "personal",
    });
    const added = await callTool(
      makeServer(),
      "playaos_add_packing_item",
      { name: "Tent", category: "shelter" },
      AUTHED,
    );
    expect(mockCreatePersonalItem).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      expect.objectContaining({ name: "Tent", category: "shelter", qty: 1 }),
    );
    expect(added.structuredContent).toMatchObject({ kind: "packing_item", slug: "me:I1" });
    expect(added._meta?.["openai/widgetAccessible"]).toBe(true);
  });

  it("set_packing_item_status requires a key and otherwise sets status for the account, defaulting to the current year", async () => {
    const anon = await callTool(
      makeServer(),
      "playaos_set_packing_item_status",
      { slug: "water/reusable-water-bottle", status: "have" },
      ANON,
    );
    expect(anon.isError).toBe(true);
    expect(mockSetPackingItemStatus).not.toHaveBeenCalled();

    mockSetPackingItemStatus.mockResolvedValue(true);
    mockGetResolvedPackingItem.mockResolvedValue({
      slug: "water/reusable-water-bottle",
      name: "Bottle",
      category: "Water",
      notes: null,
      status: "packed",
      layer: "global",
    });
    const set = await callTool(
      makeServer(),
      "playaos_set_packing_item_status",
      { slug: "water/reusable-water-bottle", status: "packed" },
      AUTHED,
    );
    expect(mockSetPackingItemStatus).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      "water/reusable-water-bottle",
      2026,
      "packed",
    );
    expect(set.structuredContent).toMatchObject({ kind: "packing_item", status: "packed" });
  });

  it("set_packing_item_status returns isError, not a card, when the write was skipped", async () => {
    mockSetPackingItemStatus.mockResolvedValue(false);
    const r = await callTool(
      makeServer(),
      "playaos_set_packing_item_status",
      { slug: "water/reusable-water-bottle", status: "packed" },
      AUTHED,
    );
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toBeUndefined();
    expect(mockGetResolvedPackingItem).not.toHaveBeenCalled();
  });

  it("pack_item returns isError, not a card, when the placement was skipped", async () => {
    mockPlacePackingItem.mockResolvedValue(false);
    const r = await callTool(
      makeServer(),
      "playaos_pack_item",
      { slug: "water/reusable-water-bottle", containerId: "11111111-1111-4111-8111-111111111111" },
      AUTHED,
    );
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toBeUndefined();
  });

  it("set_packing_item_status accepts camp_has", async () => {
    mockSetPackingItemStatus.mockResolvedValue(true);
    mockGetResolvedPackingItem.mockResolvedValue({
      slug: "shelter/rebar-caps",
      name: "Rebar caps",
      category: "Shelter",
      notes: null,
      status: "camp_has",
      layer: "global",
    });
    const set = await callTool(
      makeServer(),
      "playaos_set_packing_item_status",
      { slug: "shelter/rebar-caps", status: "camp_has" },
      AUTHED,
    );
    expect(mockSetPackingItemStatus).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      "shelter/rebar-caps",
      2026,
      "camp_has",
    );
    expect(set.structuredContent).toMatchObject({ kind: "packing_item", status: "camp_has" });
  });

  it("set_packing_item_status passes an explicit year through untouched", async () => {
    mockSetPackingItemStatus.mockResolvedValue(true);
    mockGetResolvedPackingItem.mockResolvedValue({
      slug: "water/reusable-water-bottle",
      name: "Bottle",
      category: "Water",
      notes: null,
      status: "need",
      layer: "global",
    });
    await callTool(
      makeServer(),
      "playaos_set_packing_item_status",
      { slug: "water/reusable-water-bottle", status: "need", year: 2025 },
      AUTHED,
    );
    expect(mockSetPackingItemStatus).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      "water/reusable-water-bottle",
      2025,
      "need",
    );
  });

  it("hide_packing_item requires a key and otherwise hides the slug for the account", async () => {
    const anon = await callTool(
      makeServer(),
      "playaos_hide_packing_item",
      { slug: "water/reusable-water-bottle" },
      ANON,
    );
    expect(anon.isError).toBe(true);
    expect(mockHidePackingItem).not.toHaveBeenCalled();

    mockHidePackingItem.mockResolvedValue(undefined);
    mockGetResolvedPackingItem.mockResolvedValue({
      slug: "water/reusable-water-bottle",
      name: "Bottle",
      category: "Water",
      notes: null,
      status: "have",
      layer: "global",
    });
    await callTool(makeServer(), "playaos_hide_packing_item", { slug: "water/reusable-water-bottle" }, AUTHED);
    expect(mockHidePackingItem).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      "water/reusable-water-bottle",
    );
  });

  it("unhide_packing_item requires a key and otherwise unhides the slug for the account", async () => {
    const anon = await callTool(
      makeServer(),
      "playaos_unhide_packing_item",
      { slug: "water/reusable-water-bottle" },
      ANON,
    );
    expect(anon.isError).toBe(true);
    expect(mockUnhidePackingItem).not.toHaveBeenCalled();

    mockUnhidePackingItem.mockResolvedValue(undefined);
    mockGetResolvedPackingItem.mockResolvedValue({
      slug: "water/reusable-water-bottle",
      name: "Bottle",
      category: "Water",
      notes: null,
      status: null,
      layer: "global",
    });
    await callTool(makeServer(), "playaos_unhide_packing_item", { slug: "water/reusable-water-bottle" }, AUTHED);
    expect(mockUnhidePackingItem).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      "water/reusable-water-bottle",
    );
  });

  it("join_packing_source requires a key and otherwise joins the source for the account", async () => {
    const anon = await callTool(makeServer(), "playaos_join_packing_source", { source: "community" }, ANON);
    expect(anon.isError).toBe(true);
    expect(mockJoinPackingSource).not.toHaveBeenCalled();

    mockJoinPackingSource.mockResolvedValue(undefined);
    await callTool(makeServer(), "playaos_join_packing_source", { source: "community" }, AUTHED);
    expect(mockJoinPackingSource).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", "community");
  });

  it("leave_packing_source requires a key and otherwise leaves the source for the account", async () => {
    const anon = await callTool(makeServer(), "playaos_leave_packing_source", { source: "community" }, ANON);
    expect(anon.isError).toBe(true);
    expect(mockLeavePackingSource).not.toHaveBeenCalled();

    mockLeavePackingSource.mockResolvedValue(undefined);
    await callTool(makeServer(), "playaos_leave_packing_source", { source: "community" }, AUTHED);
    expect(mockLeavePackingSource).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111", "community");
  });

  it.each(WRITE_TOOLS)("%s rejects a read-only key (no write scope) and does not write", async (tool, args) => {
    const r = await callTool(makeServer(), tool, args, READ_ONLY);
    expect(r.isError).toBe(true);
    expect(mockCreateListing).not.toHaveBeenCalled();
    expect(mockVote).not.toHaveBeenCalled();
    expect(mockCreatePersonalItem).not.toHaveBeenCalled();
    expect(mockSetPackingItemStatus).not.toHaveBeenCalled();
    expect(mockHidePackingItem).not.toHaveBeenCalled();
    expect(mockUnhidePackingItem).not.toHaveBeenCalled();
    expect(mockJoinPackingSource).not.toHaveBeenCalled();
    expect(mockLeavePackingSource).not.toHaveBeenCalled();
  });
});
