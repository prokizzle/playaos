import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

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

  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    user: { id: "user-1" } as any,
    // biome-ignore lint/suspicious/noExplicitAny: test mock
    supabase: supabase as any,
    error: null,
  });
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
