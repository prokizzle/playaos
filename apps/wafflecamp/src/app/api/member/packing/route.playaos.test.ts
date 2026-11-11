import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ValidationError } from "@/lib/errors/errors";

const mocks = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  getPlayaosBearerMember: vi.fn(),
  memberPacking: {
    getList: vi.fn(),
    setStatus: vi.fn(),
    addPersonalItem: vi.fn(),
    removePersonalItem: vi.fn(),
  },
}));

vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos" }));
vi.mock("@/lib/playaos/request", () => ({ getPlayaosBearerMember: mocks.getPlayaosBearerMember }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: mocks.getAuthenticatedUser,
  apiError: (message: string, status: number) => Response.json({ error: message }, { status }),
  apiSuccess: <T>(data: T, status = 200) => Response.json(data, { status }),
}));

import { DELETE, PATCH } from "./[id]/route";
import { GET, POST } from "./route";

function request(method: string, body?: unknown): NextRequest {
  return new Request("http://localhost/api/member/packing", {
    method,
    headers: { Authorization: "Bearer playaos-token", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as unknown as NextRequest;
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getPlayaosBearerMember.mockResolvedValue({
    domains: { memberPacking: mocks.memberPacking },
    member: { id: "member-1" },
  });
});

describe("/api/member/packing under PLAYAOS_BACKEND=playaos (ADR-103 swap)", () => {
  it("GET returns the PlayaOS list in the legacy response shape", async () => {
    mocks.memberPacking.getList.mockResolvedValue({
      year: 2026,
      categories: [{ id: "Shelter", name: "Shelter", sort_order: 0 }],
      items: [
        {
          id: "c2x1Zw",
          category_id: "Shelter",
          name: "Tent",
          priority: null,
          notes: null,
          sort_order: 2,
          status: "review",
          memberNotes: null,
          isCustom: false,
        },
      ],
    });

    const response = await GET(request("GET"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      year: 2026,
      writeContext: { profileId: "member-1", backend: "playaos", year: 2026, writeVersion: 1 },
      categories: [{ id: "Shelter", name: "Shelter", sortOrder: 0 }],
      items: [
        {
          id: "c2x1Zw",
          categoryId: "Shelter",
          name: "Tent",
          priority: null,
          notes: null,
          sortOrder: 2,
          status: "review",
          memberNotes: null,
          isCustom: false,
        },
      ],
    });
    expect(mocks.getAuthenticatedUser).not.toHaveBeenCalled();
  });

  it("401s when PlayaOS does not recognise the bearer token", async () => {
    mocks.getPlayaosBearerMember.mockResolvedValue(null);

    expect((await GET(request("GET"))).status).toBe(401);
    expect((await POST(request("POST", { name: "x", categoryId: "Shelter" }))).status).toBe(401);
    expect((await PATCH(request("PATCH", { status: "have" }), params("abc"))).status).toBe(401);
    expect((await DELETE(request("DELETE"), params("abc"))).status).toBe(401);
    expect(mocks.getAuthenticatedUser).not.toHaveBeenCalled();
  });

  it("POST adds a personal item keyed by category name", async () => {
    mocks.memberPacking.addPersonalItem.mockResolvedValue({ id: "bWU6YWJj" });

    const response = await POST(request("POST", { name: "Pillow", categoryId: "Shelter", priority: "must" }));

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: "bWU6YWJj", status: "need" });
    expect(mocks.memberPacking.addPersonalItem).toHaveBeenCalledWith({
      name: "Pillow",
      category: "Shelter",
      notes: null,
    });
  });

  it("POST validates the body", async () => {
    const response = await POST(request("POST", { name: "", categoryId: "Shelter" }));
    expect(response.status).toBe(400);
    expect(mocks.memberPacking.addPersonalItem).not.toHaveBeenCalled();
  });

  it("PATCH sets the status", async () => {
    const response = await PATCH(request("PATCH", { status: "packed" }), params("c2x1Zw"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: "c2x1Zw", status: "packed" });
    expect(mocks.memberPacking.setStatus).toHaveBeenCalledWith("c2x1Zw", "packed");
  });

  it("PATCH maps a domain validation error (e.g. review) to 400", async () => {
    mocks.memberPacking.setStatus.mockRejectedValue(new ValidationError("PlayaOS has no “Review” status."));

    const response = await PATCH(request("PATCH", { status: "review" }), params("c2x1Zw"));

    expect(response.status).toBe(400);
  });

  it("DELETE removes a personal item and maps PlayaOS 404", async () => {
    expect((await DELETE(request("DELETE"), params("bWU6YWJj"))).status).toBe(200);
    expect(mocks.memberPacking.removePersonalItem).toHaveBeenCalledWith("bWU6YWJj");

    mocks.memberPacking.removePersonalItem.mockRejectedValue(new ApiClientError(404, "not_found", "Not found"));
    expect((await DELETE(request("DELETE"), params("bWU6YWJj"))).status).toBe(404);
  });
});

it.each([401, 403])("preserves upstream packing status %s", async (status) => {
  mocks.memberPacking.getList.mockRejectedValueOnce(new ApiClientError(status, "denied", "Denied"));
  expect((await GET(request("GET"))).status).toBe(status);
});

it.each(["GET", "POST", "PATCH", "DELETE"])("returns JSON when %s authentication fails", async (method) => {
  mocks.getPlayaosBearerMember.mockRejectedValueOnce(new Error("Network unavailable"));
  const req = request(method);
  const response =
    method === "GET"
      ? await GET(req)
      : method === "POST"
        ? await POST(req)
        : method === "PATCH"
          ? await PATCH(req, params("item-1"))
          : await DELETE(req, params("item-1"));
  expect(response.status).toBe(500);
  expect((await response.json()).error).toBeTruthy();
});

describe("bound canonical packing writes", () => {
  const context = { profileId: "member-1", backend: "playaos", year: 2026, writeVersion: 1 };
  beforeEach(() => mocks.memberPacking.getList.mockResolvedValue({ year: 2026, categories: [], items: [] }));
  it("passes captured year into the canonical status write", async () => {
    const response = await PATCH(request("PATCH", { status: "packed", writeContext: context }), params("abc"));
    expect(response.status).toBe(200);
    expect(mocks.memberPacking.setStatus).toHaveBeenCalledWith("abc", "packed", 2026);
  });
  it.each([
    { profileId: "other" },
    { backend: "legacy" },
    { year: 2025 },
  ])("rejects changed context before all mutations: %j", async (change) => {
    const writeContext = { ...context, ...change };
    expect((await PATCH(request("PATCH", { status: "packed", writeContext }), params("abc"))).status).toBe(409);
    expect((await POST(request("POST", { name: "Tent", categoryId: "Shelter", writeContext }))).status).toBe(409);
    expect((await DELETE(request("DELETE", { writeContext }), params("abc"))).status).toBe(409);
    expect(mocks.memberPacking.setStatus).not.toHaveBeenCalled();
    expect(mocks.memberPacking.addPersonalItem).not.toHaveBeenCalled();
    expect(mocks.memberPacking.removePersonalItem).not.toHaveBeenCalled();
  });
  it("rejects incomplete versioned context", async () => {
    expect(
      (await PATCH(request("PATCH", { status: "packed", writeContext: { profileId: "member-1" } }), params("abc")))
        .status,
    ).toBe(400);
    expect(mocks.memberPacking.setStatus).not.toHaveBeenCalled();
  });
});

describe("event-scoped packing (ADR-132, playa-0i3qp.11.4.7)", () => {
  const EVENT = "11111111-1111-4111-8111-111111111111";
  const context = { profileId: "member-1", backend: "playaos", year: 2026, eventId: EVENT, writeVersion: 1 };
  const get = (query: string) =>
    GET(
      new Request(`http://localhost/api/member/packing${query}`, {
        headers: { Authorization: "Bearer playaos-token" },
      }) as unknown as NextRequest,
    );
  beforeEach(() => mocks.memberPacking.getList.mockResolvedValue({ year: 2026, categories: [], items: [] }));

  it("GET forwards ?eventId= and returns a write context bound to that event", async () => {
    const response = await get(`?eventId=${EVENT}`);
    expect(response.status).toBe(200);
    expect(mocks.memberPacking.getList).toHaveBeenCalledWith({ eventId: EVENT });
    expect((await response.json()).writeContext).toEqual(context);
  });

  it("GET rejects a malformed eventId with 400 before reading", async () => {
    expect((await get("?eventId=not-a-uuid")).status).toBe(400);
    expect(mocks.memberPacking.getList).not.toHaveBeenCalled();
  });

  it("PATCH re-reads the context's event and sends the event with the status write", async () => {
    const response = await PATCH(request("PATCH", { status: "packed", writeContext: context }), params("abc"));
    expect(response.status).toBe(200);
    expect(mocks.memberPacking.getList).toHaveBeenCalledWith({ eventId: EVENT });
    expect(mocks.memberPacking.setStatus).toHaveBeenCalledWith("abc", "packed", 2026, { eventId: EVENT });
  });

  it("passes a PlayaOS 409 EVENT_REQUIRED through with its code and candidates", async () => {
    const candidates = [{ id: EVENT, name: "Burn A", startDate: "2026-08-23", endDate: "2026-08-31" }];
    mocks.memberPacking.getList.mockRejectedValueOnce(
      new ApiClientError(409, "EVENT_REQUIRED", "Year 2026 needs an eventId", undefined, { candidates }),
    );
    const response = await get("");
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Year 2026 needs an eventId",
      code: "EVENT_REQUIRED",
      details: { candidates },
    });
  });

  it("passes a PlayaOS 404 for the event sent through, and still masks a missing item", async () => {
    // The message PlayaOS actually sends: `NotFoundError("Event", eventId)` via mapPortalError.
    mocks.memberPacking.getList.mockRejectedValueOnce(
      new ApiClientError(404, "NOT_FOUND", `Event not found: ${EVENT}`),
    );
    const stale = await get(`?eventId=${EVENT}`);
    expect(stale.status).toBe(404);
    expect(await stale.json()).toEqual({ error: "Event not found", code: "NOT_FOUND" });

    mocks.memberPacking.getList.mockRejectedValueOnce(new ApiClientError(404, "NOT_FOUND", "Event not found"));
    const bare = await get(`?eventId=${EVENT}`);
    expect(await bare.json()).toEqual({ error: "Event not found", code: "NOT_FOUND" });

    // A different resource's not-found that merely starts with "Event" is still an item 404.
    mocks.memberPacking.setStatus.mockRejectedValueOnce(
      new ApiClientError(404, "NOT_FOUND", "Event not found in this organization"),
    );
    const other = await PATCH(request("PATCH", { status: "packed", writeContext: context }), params("abc"));
    expect(await other.json()).toEqual({ error: "Packing item not found" });

    mocks.memberPacking.setStatus.mockRejectedValueOnce(new ApiClientError(404, "NOT_FOUND", "Item gone"));
    const item = await PATCH(request("PATCH", { status: "packed", writeContext: context }), params("abc"));
    expect(item.status).toBe(404);
    expect(await item.json()).toEqual({ error: "Packing item not found" });
  });

  it("passes a PlayaOS 403 EVENT_READ_ONLY on an archived event through, unchanged", async () => {
    mocks.memberPacking.setStatus.mockRejectedValue(
      new ApiClientError(403, "EVENT_READ_ONLY", "This event is archived and read-only"),
    );
    const response = await PATCH(request("PATCH", { status: "packed", writeContext: context }), params("abc"));
    expect(response.status).toBe(403);
    expect((await response.json()).code).toBe("EVENT_READ_ONLY");
  });

  it("keeps an older client's year-only context working unchanged", async () => {
    const { eventId: _dropped, ...older } = context;
    const response = await PATCH(request("PATCH", { status: "packed", writeContext: older }), params("abc"));
    expect(response.status).toBe(200);
    expect(mocks.memberPacking.setStatus).toHaveBeenCalledWith("abc", "packed", 2026);
    const list = await GET(request("GET"));
    expect((await list.json()).writeContext).toEqual(older);
  });
});

it("rejects malformed canonical packing delete JSON before querying or mutating items", async () => {
  const malformed = new Request("http://localhost/api/member/packing/abc", {
    method: "DELETE",
    headers: { Authorization: "Bearer playaos-token", "Content-Type": "application/json" },
    body: "{malformed",
  }) as NextRequest;
  expect((await DELETE(malformed, params("abc"))).status).toBe(400);
  expect(mocks.memberPacking.getList).not.toHaveBeenCalled();
  expect(mocks.memberPacking.removePersonalItem).not.toHaveBeenCalled();
});
