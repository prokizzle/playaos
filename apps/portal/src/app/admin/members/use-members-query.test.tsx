import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type MembersQueryParams, useMembersQuery } from "./use-members-query";

/**
 * The members table fetches the scope its page rendered (#2352 review): the token is part of the
 * cache key and the request, so switching events never shows the previous event's cached roster,
 * and the route re-authorizes the token instead of reading the event cookie another tab may change.
 */

const BASE: Omit<MembersQueryParams, "scopeToken"> = {
  page: 0,
  pageSize: 20,
  cursor: null,
  role: "all",
  status: "all",
  attending: "all",
  search: "",
  sortBy: "created_at",
  sortOrder: "desc",
};

const fetchMock = vi.fn();

function wrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  fetchMock
    .mockReset()
    .mockImplementation(
      async () =>
        new Response(JSON.stringify({ members: [], total: 0, limit: 20, offset: 0, nextCursor: null, hasMore: false })),
    );
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useMembersQuery scope", () => {
  it("sends the rendered scope token and keys the cache by it", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = renderHook((props: MembersQueryParams) => useMembersQuery(props), {
      wrapper: wrapper(client),
      initialProps: { ...BASE, scopeToken: "event-a" },
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(new URL(fetchMock.mock.calls[0][0], "http://x").searchParams.get("scope")).toBe("event-a");

    rerender({ ...BASE, scopeToken: "event-b" });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(new URL(fetchMock.mock.calls[1][0], "http://x").searchParams.get("scope")).toBe("event-b");
    expect(client.getQueryCache().findAll({ queryKey: ["admin", "members"] })).toHaveLength(2);
  });

  it("sends no scope when the page could not render one", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderHook(() => useMembersQuery({ ...BASE, scopeToken: null }), { wrapper: wrapper(client) });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(new URL(fetchMock.mock.calls[0][0], "http://x").searchParams.has("scope")).toBe(false);
  });
});
