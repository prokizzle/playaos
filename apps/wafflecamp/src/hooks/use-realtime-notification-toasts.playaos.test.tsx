import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { PlayaosBackendProvider } from "@/lib/playaos/backend-context";

const { logError } = vi.hoisted(() => ({ logError: vi.fn() }));
vi.mock("@/lib/errors/logger", () => ({ logError }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => {
    throw new Error("Legacy factory reached");
  },
}));

import { useRealtimeNotificationToasts } from "./use-realtime-notification-toasts";

beforeEach(() => {
  logError.mockReset();
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("skips initial and remounted inbox requests offline, then loads on reconnect", async () => {
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => [] });
  vi.stubGlobal("fetch", fetchMock);
  const { rerender, unmount } = renderHook(
    ({ onNotification }) => useRealtimeNotificationToasts({ role: "member", onNotification }),
    {
      initialProps: { onNotification: vi.fn() },
      wrapper: ({ children }) => <PlayaosBackendProvider backend="playaos">{children}</PlayaosBackendProvider>,
    },
  );
  await act(async () => undefined);
  rerender({ onNotification: vi.fn() });
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(fetchMock).not.toHaveBeenCalled();
  expect(logError).not.toHaveBeenCalled();
  online.mockReturnValue(true);
  await act(async () => window.dispatchEvent(new Event("online")));
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(logError).not.toHaveBeenCalled();
  unmount();
});

it("reports a genuine initial inbox failure while online", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500 }));
  const { unmount } = renderHook(() => useRealtimeNotificationToasts({ role: "member", onNotification: vi.fn() }), {
    wrapper: ({ children }) => <PlayaosBackendProvider backend="playaos">{children}</PlayaosBackendProvider>,
  });
  await waitFor(() =>
    expect(logError).toHaveBeenCalledWith(new Error("Failed to refresh notifications: 500"), {
      action: "notificationInbox",
    }),
  );
  unmount();
});
it("loads a real member inbox then toasts new records after reconnect", async () => {
  const old = { id: "old", title: "Past", body: "Old notification", category: "camp" };
  const latest = { id: "new", title: "New", body: "Second session write", category: "camp", data: { link: "/member" } };
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, json: async () => [old] })
    .mockResolvedValue({ ok: true, json: async () => [latest, old] });
  vi.stubGlobal("fetch", fetchMock);
  const onNotification = vi.fn();
  const { unmount } = renderHook(() => useRealtimeNotificationToasts({ role: "member", onNotification }), {
    wrapper: ({ children }) => <PlayaosBackendProvider backend="playaos">{children}</PlayaosBackendProvider>,
  });
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  expect(onNotification).not.toHaveBeenCalled();
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  await waitFor(() =>
    expect(onNotification).toHaveBeenCalledWith({
      title: "New",
      body: "Second session write",
      category: "camp",
      link: "/member",
    }),
  );
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(onNotification).toHaveBeenCalledTimes(1);
  unmount();
});

it("aborts an outstanding inbox request on hide and unmount", async () => {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  let signal: AbortSignal | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn((_url, options: RequestInit) => {
      signal = options.signal ?? undefined;
      return new Promise(() => undefined);
    }),
  );
  const { unmount } = renderHook(() => useRealtimeNotificationToasts({ role: "member", onNotification: vi.fn() }), {
    wrapper: ({ children }) => <PlayaosBackendProvider backend="playaos">{children}</PlayaosBackendProvider>,
  });
  expect(signal?.aborted).toBe(false);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(signal?.aborted).toBe(true);
  unmount();
});
