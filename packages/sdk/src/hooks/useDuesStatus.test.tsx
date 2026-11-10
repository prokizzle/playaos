import type { ReactNode } from "react";

import type { DuesStatus } from "@playaos/api-client";
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayaOSProvider } from "../PlayaOSProvider";
import { type UseDuesStatusResult, useDuesStatus } from "./useDuesStatus";

/** What `client.dues.list` resolves to (`Paginated<DuesStatus>` in api-client, not exported). */
type DuesListPage = { data: DuesStatus[]; nextCursor: string | null };

// Hoisted mocks: vi.mock() factories run before any imports, so the
// referenced fns must be defined via vi.hoisted to be in scope.
const mocks = vi.hoisted(() => ({
  duesList: vi.fn(),
}));

vi.mock("@playaos/api-client", () => ({
  // Each createClient call returns a NEW client object — this matches the
  // real api-client (one PlayaOSProvider mount → one client). The hook's
  // WeakMap dedup keys on this object identity, so two hook instances
  // inside the same Provider tree share a client and therefore dedup.
  createClient: () => ({ dues: { list: mocks.duesList } }),
  ApiClientError: class ApiClientError extends Error {},
}));

function withProvider(children: ReactNode) {
  return (
    <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp">
      {children}
    </PlayaOSProvider>
  );
}

beforeEach(() => {
  mocks.duesList.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useDuesStatus", () => {
  it("fetches on mount and exposes data + status='success'", async () => {
    const rows = [
      { userId: "u1", year: 2026, paymentStatus: "paid", amountOwed: "0", amountPaid: "100", balance: "0" },
    ];
    mocks.duesList.mockResolvedValue({ data: rows, nextCursor: null });

    let captured: UseDuesStatusResult | undefined;
    function Probe() {
      captured = useDuesStatus();
      return null;
    }
    render(withProvider(<Probe />));

    await waitFor(() => expect(captured?.status).toBe("success"));
    expect(captured?.data).toEqual(rows);
    expect(captured?.error).toBeUndefined();
    expect(mocks.duesList).toHaveBeenCalledTimes(1);
  });

  it("forwards memberId to the api client as { userId }", async () => {
    mocks.duesList.mockResolvedValue({ data: [], nextCursor: null });
    function Probe() {
      useDuesStatus("member-42");
      return null;
    }
    render(withProvider(<Probe />));

    await waitFor(() => expect(mocks.duesList).toHaveBeenCalled());
    expect(mocks.duesList).toHaveBeenCalledWith({ userId: "member-42" }, { signal: expect.any(AbortSignal) });
  });

  it("forwards an event or year scope with the memberId (playa-0i3qp.11.10)", async () => {
    mocks.duesList.mockResolvedValue({ data: [], nextCursor: null });
    function EventProbe() {
      useDuesStatus("member-42", { eventId: "event-spring" });
      return null;
    }
    function YearProbe() {
      useDuesStatus("member-42", { year: 2026 });
      return null;
    }
    render(
      withProvider(
        <>
          <EventProbe />
          <YearProbe />
        </>,
      ),
    );

    // Distinct scopes are distinct requests, not one deduped fetch.
    await waitFor(() => expect(mocks.duesList).toHaveBeenCalledTimes(2));
    expect(mocks.duesList).toHaveBeenCalledWith(
      { userId: "member-42", eventId: "event-spring" },
      { signal: expect.any(AbortSignal) },
    );
    expect(mocks.duesList).toHaveBeenCalledWith(
      { userId: "member-42", year: 2026 },
      { signal: expect.any(AbortSignal) },
    );
  });

  it("omits the param when called with no memberId (whole-list mode)", async () => {
    mocks.duesList.mockResolvedValue({ data: [], nextCursor: null });
    function Probe() {
      useDuesStatus();
      return null;
    }
    render(withProvider(<Probe />));

    await waitFor(() => expect(mocks.duesList).toHaveBeenCalled());
    expect(mocks.duesList).toHaveBeenCalledWith(undefined, { signal: expect.any(AbortSignal) });
  });

  it("captures errors and exposes status='error'", async () => {
    const err = new Error("boom");
    mocks.duesList.mockRejectedValue(err);

    let captured: UseDuesStatusResult | undefined;
    function Probe() {
      captured = useDuesStatus();
      return null;
    }
    render(withProvider(<Probe />));

    await waitFor(() => expect(captured?.status).toBe("error"));
    expect(captured?.error).toBe(err);
    expect(captured?.data).toBeUndefined();
  });

  it("dedups in-flight requests across two consumers asking for the same memberId", async () => {
    let resolve!: (value: unknown) => void;
    mocks.duesList.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r as typeof resolve;
        }),
    );

    function Probe() {
      useDuesStatus("member-42");
      return null;
    }
    render(
      withProvider(
        <>
          <Probe />
          <Probe />
        </>,
      ),
    );

    // Both hooks mount; dedup means only one network round-trip fires.
    await waitFor(() => expect(mocks.duesList).toHaveBeenCalled());
    expect(mocks.duesList).toHaveBeenCalledTimes(1);

    // Resolve so the dedup map cleans up before the next test.
    resolve({ data: [], nextCursor: null });
  });

  it("does NOT collide whole-list mode with a real memberId that happens to match a sentinel string", async () => {
    // Regression: an earlier version used `memberId ?? "__self__"` for the
    // dedup key, which would let `useDuesStatus("__self__")` accidentally
    // share an in-flight promise with the whole-list `useDuesStatus()` call.
    let resolve1!: (value: unknown) => void;
    let resolve2!: (value: unknown) => void;
    mocks.duesList
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolve1 = r as typeof resolve1;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolve2 = r as typeof resolve2;
          }),
      );

    function WholeList() {
      useDuesStatus();
      return null;
    }
    function MemberWithSentinelId() {
      useDuesStatus("__all__");
      return null;
    }
    render(
      withProvider(
        <>
          <WholeList />
          <MemberWithSentinelId />
        </>,
      ),
    );

    // Two distinct scopes → two distinct in-flight requests. If the keys
    // collided, only one fetch would fire.
    await waitFor(() => expect(mocks.duesList).toHaveBeenCalledTimes(2));
    expect(mocks.duesList).toHaveBeenCalledWith(undefined, { signal: expect.any(AbortSignal) });
    expect(mocks.duesList).toHaveBeenCalledWith({ userId: "__all__" }, { signal: expect.any(AbortSignal) });

    resolve1({ data: [], nextCursor: null });
    resolve2({ data: [], nextCursor: null });
  });

  it("refetch() bypasses dedup and issues a fresh request even with one in flight", async () => {
    mocks.duesList.mockResolvedValue({ data: [], nextCursor: null });

    let captured: UseDuesStatusResult | undefined;
    function Probe() {
      captured = useDuesStatus();
      return null;
    }
    render(withProvider(<Probe />));

    await waitFor(() => expect(captured?.status).toBe("success"));
    expect(mocks.duesList).toHaveBeenCalledTimes(1);

    await act(async () => {
      await captured?.refetch();
    });
    expect(mocks.duesList).toHaveBeenCalledTimes(2);
  });

  it("refetch() surfaces the new error on a failed retry", async () => {
    mocks.duesList.mockResolvedValueOnce({ data: [], nextCursor: null });
    let captured: UseDuesStatusResult | undefined;
    function Probe() {
      captured = useDuesStatus();
      return null;
    }
    render(withProvider(<Probe />));
    await waitFor(() => expect(captured?.status).toBe("success"));

    const err = new Error("retry-failed");
    mocks.duesList.mockRejectedValueOnce(err);
    await act(async () => {
      await captured?.refetch();
    });
    expect(captured?.status).toBe("error");
    expect(captured?.error).toBe(err);
  });

  it("treats empty-string memberId as 'not loaded yet' — stays idle, fires no request", async () => {
    // The dues endpoint validates userId as a UUID; sending "" would 400
    // every mount when a parent component renders before its id loads.
    // Mirrors `useMember(id)` in @playaos/react which uses
    // `enabled: Boolean(id)`. Whole-list mode (memberId === undefined) is
    // unaffected — see the omit-the-param test above.
    mocks.duesList.mockResolvedValue({ data: [], nextCursor: null });

    let captured: UseDuesStatusResult | undefined;
    function Probe() {
      captured = useDuesStatus("");
      return null;
    }
    render(withProvider(<Probe />));

    // Give React a tick — if a request were going to fire, it would by now.
    await act(async () => {
      await Promise.resolve();
    });

    expect(mocks.duesList).not.toHaveBeenCalled();
    expect(captured?.status).toBe("idle");
    expect(captured?.data).toBeUndefined();
  });

  it("clears stale data when memberId changes (no cross-scope leak)", async () => {
    // Switching from member A to member B should NOT keep showing A's
    // dues while B loads. Effect-triggered re-runs (identity change)
    // clear data; only user-triggered refetch keeps it for transition.
    mocks.duesList.mockImplementation((params?: { userId?: string }) =>
      Promise.resolve({
        data: [
          {
            userId: params?.userId ?? "all",
            year: 2026,
            paymentStatus: "paid",
            amountOwed: "0",
            amountPaid: "100",
            balance: "0",
          },
        ],
        nextCursor: null,
      }),
    );

    let captured: UseDuesStatusResult | undefined;
    function Probe({ id }: { id: string }) {
      captured = useDuesStatus(id);
      return null;
    }
    const { rerender } = render(withProvider(<Probe id="member-a" />));
    await waitFor(() => expect(captured?.status).toBe("success"));
    expect(captured?.data?.[0]?.userId).toBe("member-a");

    // Slow the next response so we can observe the loading state.
    let resolveB!: (value: unknown) => void;
    mocks.duesList.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveB = r as typeof resolveB;
        }),
    );

    rerender(withProvider(<Probe id="member-b" />));

    // While B is loading, data should NOT be A's anymore — that would
    // leak A's scope into B's view.
    await waitFor(() => expect(captured?.status).toBe("loading"));
    expect(captured?.data).toBeUndefined();

    resolveB({
      data: [
        { userId: "member-b", year: 2026, paymentStatus: "paid", amountOwed: "0", amountPaid: "100", balance: "0" },
      ],
      nextCursor: null,
    });
    await waitFor(() => expect(captured?.status).toBe("success"));
    expect(captured?.data?.[0]?.userId).toBe("member-b");
  });

  it("refetch() KEEPS stale data visible during reload (no flash of empty UI)", async () => {
    // Counterpart to the cross-scope-clear test above: user-triggered
    // refetch should preserve the previous data so the consumer's UI
    // doesn't flicker to empty before the new data arrives.
    mocks.duesList.mockResolvedValueOnce({
      data: [{ userId: "u1", year: 2026, paymentStatus: "paid", amountOwed: "0", amountPaid: "100", balance: "0" }],
      nextCursor: null,
    });

    let captured: UseDuesStatusResult | undefined;
    function Probe() {
      captured = useDuesStatus();
      return null;
    }
    render(withProvider(<Probe />));
    await waitFor(() => expect(captured?.status).toBe("success"));
    const firstData = captured?.data;

    // Slow the refetch so we can observe the in-flight loading state.
    let resolveRefetch!: (value: unknown) => void;
    mocks.duesList.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolveRefetch = r as typeof resolveRefetch;
        }),
    );

    let refetchPromise: Promise<void> = Promise.resolve();
    act(() => {
      refetchPromise = captured?.refetch() ?? Promise.resolve();
    });

    // While refetch is in flight, data should still be the previous result.
    await waitFor(() => expect(captured?.status).toBe("loading"));
    expect(captured?.data).toBe(firstData);

    resolveRefetch({
      data: [{ userId: "u1", year: 2026, paymentStatus: "paid", amountOwed: "0", amountPaid: "200", balance: "0" }],
      nextCursor: null,
    });
    await act(async () => {
      await refetchPromise;
    });
    expect(captured?.status).toBe("success");
    expect(captured?.data?.[0]?.amountPaid).toBe("200");
  });

  it("refetch() during in-flight initial fetch — refetch result wins (no stale overwrite)", async () => {
    // Race guard: if the user clicks refetch while the mount fetch is still
    // in flight, the older response must not commit after the newer one.
    let resolveInitial!: (value: unknown) => void;
    let resolveRefetch!: (value: unknown) => void;
    mocks.duesList
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveInitial = r as typeof resolveInitial;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            resolveRefetch = r as typeof resolveRefetch;
          }),
      );

    let captured: UseDuesStatusResult | undefined;
    function Probe() {
      captured = useDuesStatus();
      return null;
    }
    render(withProvider(<Probe />));
    await waitFor(() => expect(captured?.status).toBe("loading"));

    // Kick off refetch BEFORE the initial fetch resolves.
    let refetchPromise: Promise<void> = Promise.resolve();
    act(() => {
      refetchPromise = captured?.refetch() ?? Promise.resolve();
    });

    // Resolve the initial fetch with stale data — this resolution should
    // be ignored because the requestId no longer matches.
    const stale = [
      { userId: "stale", year: 2025, paymentStatus: "stale", amountOwed: "0", amountPaid: "0", balance: "0" },
    ];
    await act(async () => {
      resolveInitial(stale);
      await Promise.resolve();
    });

    // Status should still be "loading" — the stale resolution was ignored.
    expect(captured?.status).toBe("loading");

    // Now resolve the refetch with the fresh data.
    const fresh = [
      { userId: "fresh", year: 2026, paymentStatus: "paid", amountOwed: "0", amountPaid: "100", balance: "0" },
    ];
    await act(async () => {
      resolveRefetch({ data: fresh, nextCursor: null });
      await refetchPromise;
    });

    expect(captured?.status).toBe("success");
    expect(captured?.data).toEqual(fresh);
  });

  it("normalizes a non-Error throw into a real Error before exposing it", async () => {
    // Network-layer code can throw strings or anything; the hook contract
    // is `error: Error`, so a thrown string should arrive as an Error.
    mocks.duesList.mockRejectedValue("oops, plain string");

    let captured: UseDuesStatusResult | undefined;
    function Probe() {
      captured = useDuesStatus();
      return null;
    }
    render(withProvider(<Probe />));

    await waitFor(() => expect(captured?.status).toBe("error"));
    expect(captured?.error).toBeInstanceOf(Error);
    expect(captured?.error?.message).toBe("oops, plain string");
  });

  it("throws a clear error when used outside a <PlayaOSProvider>", () => {
    // Suppress React's expected console.error for the thrown render.
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    function Probe() {
      useDuesStatus();
      return null;
    }
    expect(() => render(<Probe />)).toThrow(/PlayaOSProvider/);
    spy.mockRestore();
  });

  it("unmount aborts the in-flight request via AbortSignal", async () => {
    let capturedSignal: AbortSignal | undefined;
    let resolveP!: (v: DuesListPage) => void;
    mocks.duesList.mockImplementation((_params: unknown, opts: { signal?: AbortSignal }) => {
      capturedSignal = opts?.signal;
      return new Promise((r) => {
        resolveP = r as typeof resolveP;
      });
    });

    function Probe() {
      useDuesStatus("u1");
      return null;
    }
    const { unmount } = render(withProvider(<Probe />));

    await waitFor(() => expect(mocks.duesList).toHaveBeenCalled());
    expect(capturedSignal?.aborted).toBe(false);

    unmount();
    expect(capturedSignal?.aborted).toBe(true);

    // Resolving after unmount must not throw (no setState on unmounted component).
    await act(async () => {
      resolveP({ data: [], nextCursor: null });
    });
  });

  it("dedup-aware cancel: unmounting one of two consumers does NOT abort; unmounting both does", async () => {
    let capturedSignal: AbortSignal | undefined;
    let resolveP!: (v: DuesListPage) => void;
    mocks.duesList.mockImplementation((_params: unknown, opts: { signal?: AbortSignal }) => {
      capturedSignal = opts?.signal;
      return new Promise((r) => {
        resolveP = r as typeof resolveP;
      });
    });

    function Probe() {
      useDuesStatus("shared-member");
      return null;
    }

    // Two consumers inside the same Provider share one dedup entry.
    const { rerender, unmount } = render(
      withProvider(
        <>
          <Probe key="a" />
          <Probe key="b" />
        </>,
      ),
    );

    await waitFor(() => expect(mocks.duesList).toHaveBeenCalledTimes(1));
    expect(capturedSignal?.aborted).toBe(false);

    // Drop consumer b — shared request must remain alive.
    rerender(withProvider(<Probe key="a" />));
    expect(capturedSignal?.aborted).toBe(false);
    expect(mocks.duesList).toHaveBeenCalledTimes(1); // no new request fired; dedup still active

    // Drop the last consumer — NOW the request should be aborted.
    unmount();
    expect(capturedSignal?.aborted).toBe(true);

    await act(async () => {
      resolveP({ data: [], nextCursor: null });
    });
  });
});
