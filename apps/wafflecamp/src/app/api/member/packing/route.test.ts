import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { authFailure, authSuccess, testUser } from "@/test/api-auth";

import { LEGACY_EVENT_MESSAGE } from "./write-context";

// --- Mocks ---

const mockFrom = vi.fn();

vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { GET, POST } = await import("./route");

function makeGetRequest(): NextRequest {
  return new Request("http://localhost/api/member/packing", {
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/packing", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

const categories = [{ id: "cat-1", name: "Shelter", sort_order: 1 }];
const defaultItems = [
  {
    id: "item-1",
    category_id: "cat-1",
    name: "Tent",
    priority: "must",
    notes: "Home for the week",
    sort_order: 1,
  },
];
const memberItems = [{ item_id: "item-1", status: "packed", member_notes: "Got my tent!" }];
const customItems = [
  {
    id: "custom-1",
    category_id: "cat-1",
    name: "Extra blanket",
    priority: "nice",
    status: "need",
    notes: null,
  },
];

function mockAuth(queryData?: {
  categories?: typeof categories;
  items?: typeof defaultItems;
  memberItems?: typeof memberItems;
  customItems?: typeof customItems;
}) {
  const data = {
    categories: queryData?.categories ?? categories,
    items: queryData?.items ?? defaultItems,
    memberItems: queryData?.memberItems ?? memberItems,
    customItems: queryData?.customItems ?? customItems,
  };

  // Track call order to return different data for each from() call
  let callIndex = 0;
  const responses = [
    // categories
    { data: data.categories, error: null },
    // items
    { data: data.items, error: null },
    // member_packing_items
    { data: data.memberItems, error: null },
    // member_custom_packing_items
    { data: data.customItems, error: null },
  ];

  mockFrom.mockImplementation(() => {
    const idx = callIndex++;
    const response = responses[idx % responses.length];
    return {
      select: () => ({
        order: () => response,
        eq: () => ({
          eq: () => response,
        }),
      }),
      insert: () => ({
        select: () => ({
          single: () => ({ data: { id: "new-custom-1" }, error: null }),
        }),
      }),
    };
  });

  const supabase = { from: mockFrom };

  vi.mocked(getAuthenticatedUser).mockResolvedValue(authSuccess(supabase, testUser({ id: "user-1" })));
}

describe("GET /api/member/packing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns merged default + custom items with status", async () => {
    mockAuth();

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.categories).toHaveLength(1);
    expect(body.categories[0].name).toBe("Shelter");

    expect(body.items).toHaveLength(2);

    // Default item with member status
    const tent = body.items.find((i: { name: string }) => i.name === "Tent");
    expect(tent.status).toBe("packed");
    expect(tent.isCustom).toBe(false);
    expect(tent.memberNotes).toBe("Got my tent!");

    // Custom item
    const blanket = body.items.find((i: { name: string }) => i.name === "Extra blanket");
    expect(blanket.status).toBe("need");
    expect(blanket.isCustom).toBe(true);
  });

  it("returns review status for items without member progress", async () => {
    mockAuth({ memberItems: [] });

    const res = await GET(makeGetRequest());
    const body = await res.json();

    const tent = body.items.find((i: { name: string }) => i.name === "Tent");
    expect(tent.status).toBe("review");
  });
});

describe("POST /api/member/packing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 400 when name is missing", async () => {
    mockAuth();

    const res = await POST(makePostRequest({ categoryId: "cat-1" }));
    expect(res.status).toBe(400);
  });

  it("creates custom item and returns id", async () => {
    mockAuth();

    const res = await POST(
      makePostRequest({
        name: "Solar charger",
        categoryId: "550e8400-e29b-41d4-a716-446655440000",
        priority: "nice",
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("new-custom-1");
    expect(body.status).toBe("need");
  });
});

describe("legacy packing and event scope (playa-0i3qp.11.4.7)", () => {
  const EVENT = "11111111-1111-4111-8111-111111111111";
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET refuses ?eventId= with 400: this backend is not organised by event", async () => {
    mockAuth();
    const res = await GET(
      new Request(`http://localhost/api/member/packing?eventId=${EVENT}`, {
        headers: { Authorization: "Bearer test-token" },
      }) as unknown as NextRequest,
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/send no eventId/);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("POST refuses a write context that carries an eventId with 400, before inserting", async () => {
    mockAuth();
    const writeContext = {
      profileId: "user-1",
      backend: "legacy",
      year: new Date().getFullYear(),
      eventId: EVENT,
      writeVersion: 1,
    };
    // A valid legacy category uuid, so the schema passes and the event rejection is what answers.
    const categoryId = "550e8400-e29b-41d4-a716-446655440000";
    const res = await POST(makePostRequest({ name: "Tent", categoryId, writeContext }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(LEGACY_EVENT_MESSAGE);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("an older client with no eventId still reads the legacy list unchanged", async () => {
    mockAuth();
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    expect((await res.json()).writeContext).not.toHaveProperty("eventId");
  });
});

// ---------------------------------------------------------------------------
// Branch coverage tests
// ---------------------------------------------------------------------------

describe("GET /api/member/packing – branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  // --- Branch coverage: line 48 `if (categoriesRes.error)` true branch ---
  it("returns 500 when categoriesRes fails (line 48 if branch)", async () => {
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const i = idx++;
      const ok = { data: [], error: null };
      const fail = { data: null, error: { message: "categories DB error" } };
      const results = [fail, ok, ok, ok];
      const response = results[i] ?? ok;
      return {
        select: () => ({ order: () => response, eq: () => ({ eq: () => response }) }),
      };
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "u1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toMatchObject({ error: expect.any(String) });
  });

  // --- Branch coverage: lines 55, 59, 75, 87 `data ?? []` right side (null data, no error) ---
  it("treats all null data responses as empty arrays (lines 55+59+75+87 ?? branches)", async () => {
    let _idx = 0;
    mockFrom.mockImplementation(() => {
      _idx++;
      const response = { data: null, error: null }; // all queries return null data
      return {
        select: () => ({ order: () => response, eq: () => ({ eq: () => response }) }),
      };
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "u1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items).toEqual([]);
    expect(body.categories).toEqual([]);
  });

  it("returns 401 with 'Unauthorized' when user is null and the error is empty (line 23 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 500 when itemsRes fails but categoriesRes succeeds (line 49 if branch)", async () => {
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const i = idx++;
      const ok = { data: [], error: null };
      const fail = { data: null, error: { message: "items DB error" } };
      const results = [ok, fail, ok, ok];
      const response = results[i] ?? ok;
      return {
        select: () => ({ order: () => response, eq: () => ({ eq: () => response }) }),
      };
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "u1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toMatchObject({ error: expect.any(String) });
  });

  it("returns 500 when memberItemsRes fails (line 50 if branch)", async () => {
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const i = idx++;
      const ok = { data: [], error: null };
      const fail = { data: null, error: { message: "memberItems DB error" } };
      const results = [ok, ok, fail, ok];
      const response = results[i] ?? ok;
      return {
        select: () => ({ order: () => response, eq: () => ({ eq: () => response }) }),
      };
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "u1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toMatchObject({ error: expect.any(String) });
  });

  it("returns 500 when customItemsRes fails (line 51 if branch)", async () => {
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const i = idx++;
      const ok = { data: [], error: null };
      const fail = { data: null, error: { message: "customItems DB error" } };
      const results = [ok, ok, ok, fail];
      const response = results[i] ?? ok;
      return {
        select: () => ({ order: () => response, eq: () => ({ eq: () => response }) }),
      };
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "u1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });
    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    await expect(res.json()).resolves.toMatchObject({ error: expect.any(String) });
  });

  it("uses 0 for sort_order when item.sort_order is null (line 67 ?? branch)", async () => {
    let idx = 0;
    mockFrom.mockImplementation(() => {
      const i = idx++;
      const itemsWithNullSort = [
        { id: "item-null", category_id: "cat-1", name: "Item", priority: "must", notes: null, sort_order: null },
      ];
      const responses = [
        { data: [{ id: "cat-1", name: "Shelter", sort_order: null }], error: null }, // categories
        { data: itemsWithNullSort, error: null }, // items
        { data: [], error: null }, // memberItems
        { data: [], error: null }, // customItems
      ];
      const response = responses[i] ?? { data: [], error: null };
      return {
        select: () => ({ order: () => response, eq: () => ({ eq: () => response }) }),
      };
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "u1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });
    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(res.status).toBe(200);
    // Items with null sort_order use 0 as fallback
    expect(body.items[0].sortOrder).toBe(0);
  });
});

describe("POST /api/member/packing – branch coverage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 with 'Unauthorized' when user is null and the error is empty (line 111 || branch)", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue(authFailure(""));
    const res = await POST(makePostRequest({ name: "Tent", categoryId: "11111111-1111-4111-8111-111111111111" }));
    expect(res.status).toBe(401);
  });

  it("uses null for notes when not provided (line 112 ?? branch)", async () => {
    const insertSpy = vi.fn().mockReturnValue({
      select: () => ({ single: () => ({ data: { id: "new-id" }, error: null }) }),
    });
    mockFrom.mockImplementation(() => ({ insert: insertSpy }));
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "u1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });

    const res = await POST(makePostRequest({ name: "Tent", categoryId: "11111111-1111-4111-8111-111111111111" }));
    expect(res.status).toBe(201);
    // notes was not provided → notes ?? null → null
    expect(insertSpy).toHaveBeenCalledWith(expect.objectContaining({ notes: null }));
  });

  // --- Branch coverage: line 140 `if (insertError)` true branch ---
  it("returns 500 when insert fails (line 140 if branch)", async () => {
    mockFrom.mockImplementation(() => ({
      insert: () => ({
        select: () => ({
          single: () => ({ data: null, error: { message: "Insert DB error" } }),
        }),
      }),
    }));
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "u1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });

    const res = await POST(
      makePostRequest({
        name: "Solar charger",
        categoryId: "550e8400-e29b-41d4-a716-446655440000",
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to add custom item");
  });

  // --- Branch coverage: lines 145-148 catch block ---
  it("returns 500 when an unexpected error is thrown (lines 145-148 catch branch)", async () => {
    mockFrom.mockImplementation(() => {
      throw new Error("Unexpected DB failure");
    });
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "u1" } as never,
      supabase: { from: mockFrom } as never,
      error: null,
    });

    const res = await POST(
      makePostRequest({
        name: "Solar charger",
        categoryId: "550e8400-e29b-41d4-a716-446655440000",
      }),
    );
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to add custom item");
  });
});
