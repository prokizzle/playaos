import { act, renderHook } from "@testing-library/react";

import type { Result } from "@/lib/errors/result";

import { useAction } from "./use-action";

describe("useAction", () => {
  it("returns initial state", () => {
    const mockAction = vi.fn();
    const { result } = renderHook(() => useAction(mockAction));

    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("sets loading during execution", async () => {
    let resolve: (value: Result<{ id: string }>) => void;
    const mockAction = vi.fn(
      () =>
        new Promise<Result<{ id: string }>>((r) => {
          resolve = r;
        }),
    );

    const { result } = renderHook(() => useAction(mockAction));

    let executePromise: Promise<{ id: string } | null>;
    act(() => {
      executePromise = result.current.execute();
    });

    expect(result.current.loading).toBe(true);

    await act(async () => {
      resolve?.({ success: true, data: { id: "123" } });
      await executePromise;
    });

    expect(result.current.loading).toBe(false);
  });

  it("returns data on success", async () => {
    const mockAction = vi.fn<() => Promise<Result<{ id: string }>>>().mockResolvedValue({
      success: true,
      data: { id: "123" },
    });

    const { result } = renderHook(() => useAction(mockAction));

    let data: { id: string } | null = null;
    await act(async () => {
      data = await result.current.execute();
    });

    expect(data).toEqual({ id: "123" });
    expect(result.current.error).toBeNull();
  });

  it("sets error on failure", async () => {
    const mockAction = vi.fn().mockResolvedValue({
      success: false,
      error: "Something went wrong",
      code: "UNKNOWN",
    });

    const { result } = renderHook(() => useAction(mockAction));

    let data: unknown = null;
    await act(async () => {
      data = await result.current.execute();
    });

    expect(data).toBeNull();
    expect(result.current.error).toBe("Something went wrong");
  });

  it("clears error on new execution", async () => {
    const mockAction = vi
      .fn()
      .mockResolvedValueOnce({
        success: false,
        error: "Error",
        code: "UNKNOWN",
      })
      .mockResolvedValueOnce({ success: true, data: { id: "123" } });

    const { result } = renderHook(() => useAction(mockAction));

    await act(async () => {
      await result.current.execute();
    });
    expect(result.current.error).toBe("Error");

    await act(async () => {
      await result.current.execute();
    });
    expect(result.current.error).toBeNull();
  });

  it("clearError clears the error", async () => {
    const mockAction = vi.fn().mockResolvedValue({
      success: false,
      error: "Error",
      code: "UNKNOWN",
    });

    const { result } = renderHook(() => useAction(mockAction));

    await act(async () => {
      await result.current.execute();
    });
    expect(result.current.error).toBe("Error");

    act(() => {
      result.current.clearError();
    });
    expect(result.current.error).toBeNull();
  });

  it("passes arguments to action", async () => {
    const mockAction = vi.fn().mockResolvedValue({ success: true, data: undefined });

    const { result } = renderHook(() => useAction(mockAction));

    await act(async () => {
      await result.current.execute("arg1", 42);
    });

    expect(mockAction).toHaveBeenCalledWith("arg1", 42);
  });
});
