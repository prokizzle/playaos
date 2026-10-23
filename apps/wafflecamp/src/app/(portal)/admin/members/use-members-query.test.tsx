import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { PlayaosBackendProvider } from "@/lib/playaos/backend-context";

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => {
    throw new Error("Legacy factory reached");
  },
}));

import { useMembersQuery } from "./use-members-query";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllTimers();
  vi.useRealTimers();
});
it("refetches member results after another session changes them without legacy credentials", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ members: [{ id: "m1", name: "Before" }], total: 1 }) })
    .mockResolvedValue({ ok: true, json: async () => ({ members: [{ id: "m1", name: "After" }], total: 1 }) });
  vi.stubGlobal("fetch", fetchMock);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result, unmount } = renderHook(
    () =>
      useMembersQuery({
        page: 0,
        pageSize: 50,
        role: "all",
        status: "all",
        attending: "all",
        search: "",
        sortBy: "name",
        sortOrder: "asc",
      }),
    {
      wrapper: ({ children }) => (
        <PlayaosBackendProvider backend="playaos">
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        </PlayaosBackendProvider>
      ),
    },
  );
  await waitFor(() => expect(result.current.data?.members[0].name).toBe("Before"));
  expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/api/admin/members?"), { headers: {} });
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  await waitFor(() => expect(result.current.data?.members[0].name).toBe("After"));
  unmount();
  client.clear();
});
