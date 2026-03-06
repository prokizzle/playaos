import type { NextRequest } from "next/server";

import { describe, expect, it, vi } from "vitest";

const { mockFindFirst } = vi.hoisted(() => ({
  mockFindFirst: vi.fn(),
}));

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      organizations: {
        findFirst: mockFindFirst,
      },
    },
  },
}));

import { GET } from "./route";

function makeRequest(slug?: string): NextRequest {
  const url = new URL("http://localhost:3000/api/orgs/slug-check");
  if (slug !== undefined) url.searchParams.set("slug", slug);
  return new Request(url.toString()) as unknown as NextRequest;
}

describe("GET /api/orgs/slug-check", () => {
  it("returns available: false for missing slug", async () => {
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(body).toEqual({ available: false, reason: "missing" });
  });

  it("returns available: false for reserved slug 'app'", async () => {
    const res = await GET(makeRequest("app"));
    const body = await res.json();
    expect(body).toEqual({ available: false, reason: "reserved" });
  });

  it("returns available: false for invalid slug (too short)", async () => {
    const res = await GET(makeRequest("x"));
    const body = await res.json();
    expect(body).toEqual({ available: false, reason: "invalid" });
  });

  it("returns available: true for uppercase slug (lowercased before check)", async () => {
    mockFindFirst.mockResolvedValueOnce(null);
    const res = await GET(makeRequest("MYCAP"));
    const body = await res.json();
    expect(body).toEqual({ available: true });
  });

  it("returns available: true when slug is free", async () => {
    mockFindFirst.mockResolvedValueOnce(null);
    const res = await GET(makeRequest("waffles"));
    const body = await res.json();
    expect(body).toEqual({ available: true });
  });

  it("returns available: false when slug is taken", async () => {
    mockFindFirst.mockResolvedValueOnce({ id: "existing-org" });
    const res = await GET(makeRequest("waffles"));
    const body = await res.json();
    expect(body).toEqual({ available: false });
  });
});
