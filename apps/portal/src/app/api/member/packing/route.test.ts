import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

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

const mockGetResolvedPackingList = vi.fn();
const mockCreatePersonalItem = vi.fn();
const mockSetPackingItemStatus = vi.fn();
const mockDeletePersonalItem = vi.fn();
const mockIsKnownPackingSlug = vi.fn();

vi.mock("@playa-os/portal-data/queries/packing", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/portal-data/queries/packing")>(
    "@playa-os/portal-data/queries/packing",
  );
  return {
    ...actual,
    getResolvedPackingList: (...args: unknown[]) => mockGetResolvedPackingList(...args),
    createPersonalItem: (...args: unknown[]) => mockCreatePersonalItem(...args),
    setPackingItemStatus: (...args: unknown[]) => mockSetPackingItemStatus(...args),
    deletePersonalItem: (...args: unknown[]) => mockDeletePersonalItem(...args),
    isKnownPackingSlug: (...args: unknown[]) => mockIsKnownPackingSlug(...args),
    personalItemIdFromSlug: (slug: string) => (slug.startsWith("me:") ? slug.slice(3) : null),
  };
});

const { getAuthenticatedUser } = await import("@playa-os/portal-infra/api/auth");
const { GET, POST, PATCH, DELETE } = await import("./route");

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

function makeJsonRequest(method: string, body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/packing", {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function makeDeleteRequest(slug?: string): NextRequest {
  const url = slug
    ? `http://localhost/api/member/packing?slug=${encodeURIComponent(slug)}`
    : "http://localhost/api/member/packing";
  return new Request(url, {
    method: "DELETE",
    headers: { Authorization: "Bearer test-token" },
  }) as unknown as NextRequest;
}

function mockAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "user-1",
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      supabaseUserId: "sb-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

const resolvedItems = [
  {
    slug: "shelter-setup/tent",
    category: "Shelter",
    name: "Tent",
    notes: "Home for the week",
    shelters: [],
    qty: null,
    unit: null,
    source: null,
    contested: null,
    sortOrder: 1,
    layer: "global" as const,
    status: "packed",
    memberNotes: "Got my tent!",
    containerId: null,
    containerName: null,
  },
  {
    slug: "me:custom-1",
    category: "Shelter",
    name: "Extra blanket",
    notes: null,
    shelters: [],
    qty: 1,
    unit: null,
    source: null,
    contested: null,
    sortOrder: 0,
    layer: "personal" as const,
    status: "need",
    memberNotes: null,
    containerId: null,
    containerName: null,
  },
];

describe("GET /api/member/packing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetResolvedPackingList.mockResolvedValue(resolvedItems);
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
    });

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(401);
  });

  it("returns composed items with status and member notes", async () => {
    mockAuth();

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.categories).toHaveLength(1);
    expect(body.categories[0].name).toBe("Shelter");
    expect(body.items).toHaveLength(2);

    const tent = body.items.find((i: { name: string }) => i.name === "Tent");
    expect(tent.status).toBe("packed");
    expect(tent.isCustom).toBe(false);
    expect(tent.memberNotes).toBe("Got my tent!");
    expect(tent.id).toBe("shelter-setup/tent");

    const blanket = body.items.find((i: { name: string }) => i.name === "Extra blanket");
    expect(blanket.status).toBe("need");
    expect(blanket.isCustom).toBe(true);
  });

  it("defaults unset status to need", async () => {
    mockAuth();
    mockGetResolvedPackingList.mockResolvedValue([{ ...resolvedItems[0], status: null, memberNotes: null }]);

    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.items[0].status).toBe("need");
  });

  it("preserves camp_has", async () => {
    mockAuth();
    mockGetResolvedPackingList.mockResolvedValue([{ ...resolvedItems[1], status: "camp_has" }]);

    const res = await GET(makeGetRequest());
    const body = await res.json();
    expect(body.items[0].status).toBe("camp_has");
  });
});

describe("GET /api/member/packing - error cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 500 on unexpected GET error", async () => {
    mockAuth();
    mockGetResolvedPackingList.mockRejectedValue(new Error("DB failure"));

    const res = await GET(makeGetRequest());
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to fetch packing list");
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

    const res = await POST(makePostRequest({ name: "Tent", category: "Shelter" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 when name is missing", async () => {
    mockAuth();

    const res = await POST(makePostRequest({ category: "Shelter" }));
    expect(res.status).toBe(400);
  });

  it("creates a personal item and returns the me: slug", async () => {
    mockAuth();
    mockCreatePersonalItem.mockResolvedValue({ id: "new-custom-1" });

    const res = await POST(makePostRequest({ name: "Solar charger", category: "Power" }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("me:new-custom-1");
    expect(body.status).toBe("need");
    expect(mockCreatePersonalItem).toHaveBeenCalledWith("sb-1", {
      name: "Solar charger",
      category: "Power",
      notes: null,
    });
  });

  it("returns 500 on unexpected POST error", async () => {
    mockAuth();
    mockCreatePersonalItem.mockRejectedValue(new Error("Insert failed"));

    const res = await POST(makePostRequest({ name: "Solar charger", category: "Power" }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to add custom item");
  });
});

describe("PATCH /api/member/packing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetResolvedPackingList.mockResolvedValue(resolvedItems);
    mockSetPackingItemStatus.mockResolvedValue(true);
    mockIsKnownPackingSlug.mockResolvedValue(true);
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
    });

    const res = await PATCH(makeJsonRequest("PATCH", { slug: "item-1", status: "packed" }));
    expect(res.status).toBe(401);
  });

  it("returns 400 when status is invalid", async () => {
    mockAuth();

    const res = await PATCH(makeJsonRequest("PATCH", { slug: "item-1", status: "invalid" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 when slug is not on the composed list", async () => {
    mockAuth();
    mockIsKnownPackingSlug.mockResolvedValue(false);

    const res = await PATCH(makeJsonRequest("PATCH", { slug: "not-a-real/item", status: "packed" }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Unknown packing item");
    expect(mockSetPackingItemStatus).not.toHaveBeenCalled();
  });

  it("upserts status by slug from the body", async () => {
    mockAuth();

    const res = await PATCH(makeJsonRequest("PATCH", { slug: "shelter-setup/tent", status: "packed" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe("shelter-setup/tent");
    expect(body.status).toBe("packed");
    expect(mockSetPackingItemStatus).toHaveBeenCalledWith("sb-1", "shelter-setup/tent", 2026, "packed");
  });

  it("returns 404 when the write was skipped because the item is gone", async () => {
    mockAuth();
    mockSetPackingItemStatus.mockResolvedValue(false);

    const res = await PATCH(makeJsonRequest("PATCH", { slug: "shelter-setup/tent", status: "packed" }));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ error: "Packing item not found" });
  });
});

describe("DELETE /api/member/packing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDeletePersonalItem.mockResolvedValue(undefined);
  });

  it("returns 401 when not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Invalid or expired token",
    });

    const res = await DELETE(makeDeleteRequest("me:item-1"));
    expect(res.status).toBe(401);
  });

  it("deletes a personal item", async () => {
    mockAuth();

    const res = await DELETE(makeDeleteRequest("me:item-1"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.deleted).toBe(true);
    expect(mockDeletePersonalItem).toHaveBeenCalledWith("sb-1", "item-1");
  });

  it("rejects deleting a base-list slug", async () => {
    mockAuth();

    const res = await DELETE(makeDeleteRequest("shelter-setup/tent"));
    expect(res.status).toBe(400);
    expect(mockDeletePersonalItem).not.toHaveBeenCalled();
  });

  it("returns 500 when delete fails", async () => {
    mockAuth();
    mockDeletePersonalItem.mockRejectedValue(new Error("Delete failed"));

    const res = await DELETE(makeDeleteRequest("me:item-1"));
    expect(res.status).toBe(500);
  });
});
