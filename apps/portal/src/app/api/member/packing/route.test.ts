import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

vi.mock("@playa-os/portal-infra/api/auth", () => ({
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
  addBreadcrumb: vi.fn(),
}));

vi.mock("@playa-os/portal-data/queries/active-year", () => ({
  getActiveCampYear: vi.fn().mockResolvedValue(2026),
}));

const mockFindManyCategories = vi.fn();
const mockFindManyItems = vi.fn();
const mockFindManyMemberItems = vi.fn();
const mockFindManyCustomItems = vi.fn();
const mockInsertChain = vi.fn();

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      packingListCategories: { findMany: (...args: unknown[]) => mockFindManyCategories(...args) },
      packingListItems: { findMany: (...args: unknown[]) => mockFindManyItems(...args) },
      memberPackingItems: { findMany: (...args: unknown[]) => mockFindManyMemberItems(...args) },
      memberCustomPackingItems: { findMany: (...args: unknown[]) => mockFindManyCustomItems(...args) },
    },
    insert: (...args: unknown[]) => mockInsertChain(...args),
  },
}));

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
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

const categories = [{ id: "cat-1", name: "Shelter", sortOrder: 1 }];
const defaultItems = [
  {
    id: "item-1",
    categoryId: "cat-1",
    name: "Tent",
    notes: "Home for the week",
    sortOrder: 1,
  },
];
const memberItems = [{ itemId: "item-1", status: "packed", memberNotes: "Got my tent!" }];
const customItems = [
  {
    id: "custom-1",
    categoryId: "cat-1",
    name: "Extra blanket",
    status: "need",
    notes: null,
  },
];

function mockAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "user-1",
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      name: "Test Member",
      clerkUserId: "clerk-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
  mockFindManyCategories.mockResolvedValue(categories);
  mockFindManyItems.mockResolvedValue(defaultItems);
  mockFindManyMemberItems.mockResolvedValue(memberItems);
  mockFindManyCustomItems.mockResolvedValue(customItems);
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

  it("returns need status for items without member progress", async () => {
    mockAuth();
    mockFindManyMemberItems.mockResolvedValue([]);

    const res = await GET(makeGetRequest());
    const body = await res.json();

    const tent = body.items.find((i: { name: string }) => i.name === "Tent");
    expect(tent.status).toBe("need");
  });

  it("maps legacy statuses (review → need, camp_has → have) for default and custom items", async () => {
    mockAuth();
    mockFindManyMemberItems.mockResolvedValue([{ itemId: "item-1", status: "review", memberNotes: null }]);
    mockFindManyCustomItems.mockResolvedValue([
      { id: "custom-1", categoryId: "cat-1", name: "Extra blanket", status: "camp_has", notes: null },
    ]);

    const res = await GET(makeGetRequest());
    const body = await res.json();

    const tent = body.items.find((i: { name: string }) => i.name === "Tent");
    expect(tent.status).toBe("need");
    const blanket = body.items.find((i: { name: string }) => i.name === "Extra blanket");
    expect(blanket.status).toBe("have");
  });
});

describe("GET /api/member/packing - error cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 500 on unexpected GET error", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: {
        id: "user-1",
        role: "member",
        orgId: "org-1",
        email: "member@example.com",
        name: "Test Member",
        clerkUserId: "clerk-1",
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any,
      error: null,
    });
    mockFindManyCategories.mockRejectedValue(new Error("DB failure"));
    mockFindManyItems.mockResolvedValue([]);
    mockFindManyMemberItems.mockResolvedValue([]);
    mockFindManyCustomItems.mockResolvedValue([]);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch packing list");
  });

  it("uses sortOrder 0 fallback for categories and items with null sortOrder", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: {
        id: "user-1",
        role: "member",
        orgId: "org-1",
        email: "member@example.com",
        name: "Test Member",
        clerkUserId: "clerk-1",
        // biome-ignore lint/suspicious/noExplicitAny: test mock
      } as any,
      error: null,
    });
    mockFindManyCategories.mockResolvedValue([{ id: "cat-1", name: "Shelter", sortOrder: null }]);
    mockFindManyItems.mockResolvedValue([
      { id: "item-1", categoryId: "cat-1", name: "Tent", notes: null, sortOrder: null },
    ]);
    mockFindManyMemberItems.mockResolvedValue([]);
    mockFindManyCustomItems.mockResolvedValue([]);

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.categories[0].sortOrder).toBe(0);
    expect(body.items[0].sortOrder).toBe(0);
  });
});

describe("POST /api/member/packing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
    });

    const res = await POST(makePostRequest({ name: "Tent", categoryId: "550e8400-e29b-41d4-a716-446655440000" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 when name is missing", async () => {
    mockAuth();

    const res = await POST(makePostRequest({ categoryId: "cat-1" }));
    expect(res.status).toBe(400);
  });

  it("creates custom item and returns id", async () => {
    mockAuth();

    const returningMock = vi.fn().mockResolvedValue([{ id: "new-custom-1" }]);
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(
      makePostRequest({
        name: "Solar charger",
        categoryId: "550e8400-e29b-41d4-a716-446655440000",
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("new-custom-1");
    expect(body.status).toBe("need");
  });

  it("returns 500 on unexpected POST error", async () => {
    mockAuth();
    mockInsertChain.mockImplementation(() => {
      throw new Error("Insert failed");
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
