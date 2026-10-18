import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { useMemberSearch } from "./use-member-search";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});
function deferred<T>() {
  let resolve: ((value: T) => void) | undefined;
  let reject: ((error: Error) => void) | undefined;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve: (value: T) => resolve?.(value), reject: (error: Error) => reject?.(error) };
}
it("ignores older search results after a newer query completes", async () => {
  const old = deferred<{ id: string; name: string }[]>();
  const search = vi
    .fn()
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce([{ id: "new", name: "New" }]);
  const { result } = renderHook(() => useMemberSearch(search));
  act(() => result.current.search("old"));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  act(() => result.current.search("new"));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  await act(async () => old.resolve([{ id: "old", name: "Old" }]));
  expect(result.current.results).toEqual([{ id: "new", name: "New" }]);
});
it("invalidates an in-flight query when selection resets the query", async () => {
  const old = deferred<{ id: string; name: string }[]>();
  const { result } = renderHook(() => useMemberSearch(() => old.promise));
  act(() => result.current.search("old"));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  act(() => result.current.setQuery(""));
  await act(async () => old.resolve([{ id: "old", name: "Old" }]));
  expect(result.current.results).toEqual([]);
  expect(result.current.isSearching).toBe(false);
});
it("ignores superseded failures and loading completion", async () => {
  const old = deferred<{ id: string; name: string }[]>();
  const latest = deferred<{ id: string; name: string }[]>();
  const search = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
  const { result } = renderHook(() => useMemberSearch(search));
  act(() => result.current.search("old"));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  act(() => result.current.search("new"));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300);
  });
  await act(async () => old.reject(new Error("old failure")));
  expect(result.current.searchError).toBeNull();
  expect(result.current.isSearching).toBe(true);
  await act(async () => latest.resolve([]));
});
