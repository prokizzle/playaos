import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { useAdminRecordAction } from "./use-admin-record-action";

it("keeps a saved write locked after failed refresh and retries only the read", async () => {
  const write = vi.fn().mockResolvedValue({ ok: true });
  const reload = vi.fn().mockRejectedValueOnce(new Error("Offline")).mockResolvedValue(undefined);
  const { result } = renderHook(() => useAdminRecordAction({ ownerKey: "a", reload }));
  await act(async () => {
    expect(await result.current.execute(write)).toEqual({ ok: true });
  });
  expect(result.current.saved).toBe(true);
  expect(result.current.needsReload).toBe(true);
  await act(async () => {
    await result.current.execute(write);
  });
  expect(write).toHaveBeenCalledTimes(1);
  await act(async () => {
    await result.current.retryRead();
  });
  expect(write).toHaveBeenCalledTimes(1);
  expect(reload).toHaveBeenCalledTimes(2);
  expect(result.current.needsReload).toBe(false);
});
it.each([false, true])("reconciles failed or ambiguous writes without claiming a receipt (%s)", async (thrown) => {
  const write = thrown
    ? vi.fn().mockRejectedValue(new Error("Response lost"))
    : vi.fn().mockResolvedValue({ ok: false, error: "Denied" });
  const reload = vi.fn().mockResolvedValue(undefined);
  const { result } = renderHook(() => useAdminRecordAction({ ownerKey: "a", reload }));
  await act(async () => {
    await result.current.execute(write);
  });
  expect(result.current.saved).toBe(false);
  expect(result.current.needsReload).toBe(true);
  await act(async () => {
    await result.current.execute(write);
    await result.current.retryRead();
  });
  expect(write).toHaveBeenCalledTimes(1);
  expect(reload).toHaveBeenCalledTimes(1);
});
it("ignores A-to-B-to-A stale writes and prevents simultaneous operations", async () => {
  let finish: ((value: { ok: true }) => void) | undefined;
  const write = vi.fn(
    () =>
      new Promise<{ ok: true }>((resolve) => {
        finish = resolve;
      }),
  );
  const reload = vi.fn().mockResolvedValue(undefined);
  const { result, rerender } = renderHook(({ id }) => useAdminRecordAction({ ownerKey: id, reload }), {
    initialProps: { id: "a" },
  });
  let request: Promise<unknown> | undefined;
  act(() => {
    request = result.current.execute(write);
    void result.current.execute(write);
  });
  expect(write).toHaveBeenCalledTimes(1);
  rerender({ id: "b" });
  rerender({ id: "a" });
  await act(async () => {
    finish?.({ ok: true });
    await request;
  });
  expect(result.current.saved).toBe(false);
  expect(reload).not.toHaveBeenCalled();
  expect(result.current.busy).toBe(false);
});
