import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { useMemberOnboarding } from "./MemberOnboardingController";

const pending = (nextGate: "documents" | "profile") => ({
  gates: {
    year: 2027,
    eventId: null,
    nextGate,
    remainingCount: 1,
    totalCount: 5,
    steps: [{ id: nextGate, status: "pending" as const, skippable: false, requirements: [] }],
  },
});
const ready = { gates: { year: 2027, eventId: null, nextGate: null, remainingCount: 0, totalCount: 5, steps: [] } };

it("advances only from the refreshed API response after successful signing", async () => {
  const load = vi.fn().mockResolvedValue(pending("profile"));
  const { result } = renderHook(() => useMemberOnboarding(pending("documents"), load));
  await act(async () => {
    await result.current.commit(async () => ({ success: true as const, data: "signature" }));
  });
  expect(load).toHaveBeenCalledOnce();
  expect(result.current.snapshot.gates.nextGate).toBe("profile");
});

it("never unlocks a gate from a local mutation result", async () => {
  const load = vi.fn().mockResolvedValue(pending("documents"));
  const { result } = renderHook(() => useMemberOnboarding(pending("documents"), load));
  await act(async () => {
    await result.current.commit(async () => ({ success: true as const, data: undefined }));
  });
  expect(result.current.snapshot.gates.nextGate).toBe("documents");
});

it("does not refresh or advance after a failed mutation", async () => {
  const load = vi.fn();
  const { result } = renderHook(() => useMemberOnboarding(pending("documents"), load));
  await act(async () => {
    await result.current.commit(async () => ({ success: false as const, error: "Not saved" }));
  });
  expect(load).not.toHaveBeenCalled();
  expect(result.current.snapshot.gates.nextGate).toBe("documents");
  expect(result.current.error).toBe("Not saved");
});

it("keeps saved signatures saved when refresh fails and retries only the read", async () => {
  const load = vi.fn().mockRejectedValueOnce(new Error("Offline")).mockResolvedValue(ready);
  const save = vi.fn().mockResolvedValue({ success: true as const, data: "signature" });
  const onReady = vi.fn();
  const { result } = renderHook(() => useMemberOnboarding(pending("documents"), load, onReady));
  await act(async () => {
    expect((await result.current.commit(save)).success).toBe(true);
  });
  expect(result.current.snapshot.gates.nextGate).toBe("documents");
  expect(result.current.error).toContain("Offline");
  expect(onReady).not.toHaveBeenCalled();
  await act(async () => {
    await result.current.refresh();
  });
  expect(save).toHaveBeenCalledOnce();
  expect(result.current.snapshot.gates.nextGate).toBeNull();
  expect(onReady).toHaveBeenCalledOnce();
});

it("ignores a stale read that finishes after a newer state", async () => {
  let finishOld: ((value: ReturnType<typeof pending>) => void) | undefined;
  const load = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOld = resolve;
        }),
    )
    .mockResolvedValue(ready);
  const { result } = renderHook(() => useMemberOnboarding(pending("documents"), load));
  let older: Promise<boolean> | undefined;
  act(() => {
    older = result.current.refresh();
  });
  await act(async () => {
    await result.current.refresh();
  });
  await act(async () => {
    finishOld?.(pending("documents"));
    await older;
  });
  expect(result.current.snapshot.gates.nextGate).toBeNull();
});

it("turns transport failure into a visible error without advancing", async () => {
  const { result } = renderHook(() => useMemberOnboarding(pending("documents"), vi.fn()));
  await act(async () => {
    await result.current.commit(async () => {
      throw new Error("Network unavailable");
    });
  });
  expect(result.current.error).toBe("Network unavailable");
  expect(result.current.isPending).toBe(false);
});

it("does not manufacture a completion event for an already-complete initial snapshot", () => {
  const onReady = vi.fn();
  const { result } = renderHook(() => useMemberOnboarding(ready, vi.fn(), onReady));
  expect(result.current.snapshot.gates.nextGate).toBeNull();
  expect(onReady).not.toHaveBeenCalled();
});

it("can defer refresh for a saved shelter share screen without inventing completion", async () => {
  const load = vi.fn().mockResolvedValue(ready);
  const { result } = renderHook(() => useMemberOnboarding(pending("profile"), load));
  await act(async () => {
    await result.current.commit(async () => ({ success: true as const, data: "share-url" }), { refresh: false });
  });
  expect(load).not.toHaveBeenCalled();
  expect(result.current.snapshot.gates.nextGate).toBe("profile");
  await act(async () => {
    await result.current.refresh();
  });
  expect(result.current.snapshot.gates.nextGate).toBeNull();
});

it("does not report a superseded read as a fetch failure", async () => {
  let finish: ((value: ReturnType<typeof pending>) => void) | undefined;
  const load = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValueOnce(ready);
  const { result } = renderHook(() => useMemberOnboarding(pending("documents"), load));
  let old: Promise<boolean> | undefined;
  act(() => {
    old = result.current.refresh();
  });
  await act(async () => {
    await result.current.refresh();
  });
  let oldResult: boolean | undefined;
  await act(async () => {
    finish?.(pending("documents"));
    oldResult = await old;
  });
  expect(oldResult).toBe(true);
  expect(result.current.error).toBeNull();
  expect(result.current.snapshot.gates.nextGate).toBeNull();
});
it("ignores an old failed read once a newer read has succeeded", async () => {
  let fail: ((cause: Error) => void) | undefined;
  const load = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        }),
    )
    .mockResolvedValueOnce(ready);
  const { result } = renderHook(() => useMemberOnboarding(pending("documents"), load));
  let old: Promise<boolean> | undefined;
  act(() => {
    old = result.current.refresh();
  });
  await act(async () => {
    await result.current.refresh();
  });
  let oldResult: boolean | undefined;
  await act(async () => {
    fail?.(new Error("Old failure"));
    oldResult = await old;
  });
  expect(oldResult).toBe(true);
  expect(result.current.error).toBeNull();
  expect(result.current.snapshot.gates.nextGate).toBeNull();
});

it.each([false, true])(
  "retires a stalled read after a newer response, including commit refresh (%s)",
  async (throughCommit) => {
    let finishOld: ((value: ReturnType<typeof pending>) => void) | undefined;
    const load = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishOld = resolve;
          }),
      )
      .mockResolvedValueOnce(pending("profile"));
    const { result } = renderHook(() => useMemberOnboarding(pending("documents"), load));
    let old: Promise<unknown> | undefined;
    await act(async () => {
      old = throughCommit
        ? result.current.commit(async () => ({ success: true as const, data: undefined }))
        : result.current.refresh();
      await Promise.resolve();
    });
    expect(result.current.isPending).toBe(true);
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.snapshot.gates.nextGate).toBe("profile");
    expect(result.current.isPending).toBe(false);
    await act(async () => {
      finishOld?.(pending("documents"));
      await old;
    });
    expect(result.current.isPending).toBe(false);
  },
);

it("keeps an active write busy when a separate progress read finishes", async () => {
  let finishWrite: ((value: { success: true; data: undefined }) => void) | undefined;
  const { result } = renderHook(() =>
    useMemberOnboarding(pending("documents"), vi.fn().mockResolvedValue(pending("profile"))),
  );
  let write: Promise<unknown> | undefined;
  act(() => {
    write = result.current.commit(
      () =>
        new Promise<{ success: true; data: undefined }>((resolve) => {
          finishWrite = resolve;
        }),
      { refresh: false },
    );
  });
  await act(async () => {
    await result.current.refresh();
  });
  expect(result.current.isPending).toBe(true);
  await act(async () => {
    finishWrite?.({ success: true, data: undefined });
    await write;
  });
  expect(result.current.isPending).toBe(false);
});
