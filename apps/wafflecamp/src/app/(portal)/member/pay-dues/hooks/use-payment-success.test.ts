import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { usePaymentSuccess } from "./use-payment-success";

// Mock Supabase Realtime client
const mockSubscribe = vi.fn();
const mockRemoveChannel = vi.fn();

const mockOn = vi.fn().mockImplementation(() => ({
  on: mockOn,
  subscribe: mockSubscribe,
}));

const mockChannel = vi.fn().mockReturnValue({
  on: mockOn,
  subscribe: mockSubscribe,
});

// Polling query mock — supabase.from("dues_payments").select("category").eq().eq().not()
// resolves to { data, error }. Both fields are widened to nullable / unknown so individual
// tests can `mockImplementationOnce` with either a row set or an error payload without
// fighting TypeScript narrowing.
type QueryResult = {
  data: Array<{ category: string | null }> | null;
  error: { message: string } | null;
};
const queryResult = vi.fn<() => Promise<QueryResult>>(() => Promise.resolve({ data: [], error: null }));
const mockNot = vi.fn(() => queryResult());
const mockEq2 = vi.fn(() => ({ not: mockNot }));
const mockEq1 = vi.fn(() => ({ eq: mockEq2 }));
const mockSelect = vi.fn(() => ({ eq: mockEq1 }));
const mockFrom = vi.fn(() => ({ select: mockSelect }));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    channel: mockChannel,
    removeChannel: mockRemoveChannel,
    from: mockFrom,
  }),
}));

const YEAR = 2026;
const VALID_USER_ID = "00000000-0000-0000-0000-000000000000";

describe("usePaymentSuccess", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryResult.mockImplementation(() => Promise.resolve({ data: [], error: null }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("subscribes to dues_payments for a valid UUID userId", () => {
    renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    expect(mockChannel).toHaveBeenCalledWith(`dues-paid-${VALID_USER_ID}`);
    expect(mockOn).toHaveBeenCalledWith(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "dues_payments",
        filter: `user_id=eq.${VALID_USER_ID}`,
      },
      expect.any(Function),
    );
    expect(mockSubscribe).toHaveBeenCalled();
  });

  it("does not subscribe when userId is not a valid UUID (e.g. Storyblok preview)", () => {
    renderHook(() => usePaymentSuccess("preview", YEAR));

    expect(mockChannel).not.toHaveBeenCalled();
    expect(mockOn).not.toHaveBeenCalled();
    expect(mockSubscribe).not.toHaveBeenCalled();
    expect(mockRemoveChannel).not.toHaveBeenCalled();
  });

  it("sets paid=true and populates paidCategories when INSERT payload matches the year", async () => {
    vi.useFakeTimers();
    try {
      queryResult.mockImplementationOnce(() =>
        Promise.resolve({
          data: [{ category: "base_dues" }, { category: "rv_dues" }, { category: "base_dues" }],
          error: null,
        }),
      );

      const { result } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

      const onCallback = mockOn.mock.calls[0][2] as (payload: { new: { year: number | null } }) => void;

      await act(async () => {
        onCallback({ new: { year: YEAR } });
        // Advance past the INSERT debounce window so fetchAllCategories runs.
        await vi.advanceTimersByTimeAsync(500);
      });

      expect(result.current.paid).toBe(true);
      expect(result.current.paidCategories).toEqual(["base_dues", "rv_dues"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("debounces multiple INSERTs into a single fetch (multi-line-item payment race fix)", async () => {
    vi.useFakeTimers();
    try {
      queryResult.mockImplementationOnce(() =>
        Promise.resolve({
          data: [{ category: "base_dues" }, { category: "rv_dues" }, { category: "donation" }],
          error: null,
        }),
      );

      const { result } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));
      const onCallback = mockOn.mock.calls[0][2] as (payload: { new: { year: number | null } }) => void;
      const baselineFromCalls = mockFrom.mock.calls.length;

      await act(async () => {
        // Three INSERTs arrive rapidly (webhook inserts base + RV + donation sequentially).
        onCallback({ new: { year: YEAR } });
        await vi.advanceTimersByTimeAsync(100);
        onCallback({ new: { year: YEAR } });
        await vi.advanceTimersByTimeAsync(100);
        onCallback({ new: { year: YEAR } });
        // At this point only 200ms have passed — debounce shouldn't have fired yet.
        expect(mockFrom.mock.calls.length).toBe(baselineFromCalls);
        // Advance past the debounce window — only ONE fetch should fire, capturing all rows.
        await vi.advanceTimersByTimeAsync(500);
      });

      expect(mockFrom.mock.calls.length - baselineFromCalls).toBe(1);
      expect(result.current.paid).toBe(true);
      expect(result.current.paidCategories).toEqual(["base_dues", "rv_dues", "donation"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not set paid when INSERT payload has a different year", () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

      const onCallback = mockOn.mock.calls[0][2] as (payload: { new: { year: number | null } }) => void;

      act(() => {
        onCallback({ new: { year: YEAR - 1 } });
      });

      // Even after the debounce window, nothing should have been scheduled.
      vi.advanceTimersByTime(500);

      expect(result.current.paid).toBe(false);
      expect(result.current.paidCategories).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("warns (not errors) when subscribe callback receives a transient transport error", async () => {
    renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    const subscribeCallback = mockSubscribe.mock.calls[0][0] as (status: string, err?: Error) => void;
    const err = new Error("socket closed: 1006");
    subscribeCallback("CHANNEL_ERROR", err);

    const logger = await import("@/lib/errors/logger");
    // A dropped Realtime transport is expected and self-healing (polling fallback), so it must
    // NOT page Sentry via logError — warn only (Axiom). See WAFFLES-ADMIN-81.
    expect(vi.mocked(logger.logError)).not.toHaveBeenCalled();
    expect(vi.mocked(logger.logWarning)).toHaveBeenCalledWith(
      expect.stringContaining("falling back to polling"),
      expect.objectContaining({
        action: "usePaymentSuccess.subscribe",
        extra: expect.objectContaining({ status: "CHANNEL_ERROR", error: "socket closed: 1006" }),
      }),
    );
  });

  it("does not log when subscribe callback has no error", async () => {
    renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

    const subscribeCallback = mockSubscribe.mock.calls[0][0] as (status: string, err?: Error) => void;
    subscribeCallback("SUBSCRIBED", undefined);

    const logger = await import("@/lib/errors/logger");
    expect(vi.mocked(logger.logError)).not.toHaveBeenCalled();
    expect(vi.mocked(logger.logWarning)).not.toHaveBeenCalled();
  });

  describe("polling fallback", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("starts polling when subscribe reports an error", async () => {
      renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

      const subscribeCallback = mockSubscribe.mock.calls[0][0] as (status: string, err?: Error) => void;
      subscribeCallback("CHANNEL_ERROR", new Error("WebSocket dropped"));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });

      expect(mockFrom).toHaveBeenCalledWith("dues_payments");
      expect(mockSelect).toHaveBeenCalledWith("category");
    });

    it("sets paid=true with categories when polling finds payment rows, then stops polling", async () => {
      queryResult.mockImplementationOnce(() =>
        Promise.resolve({
          data: [{ category: "base_dues" }, { category: "donation" }],
          error: null,
        }),
      );

      const { result } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

      const subscribeCallback = mockSubscribe.mock.calls[0][0] as (status: string, err?: Error) => void;
      subscribeCallback("CHANNEL_ERROR", new Error("transport failure"));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });

      expect(result.current.paid).toBe(true);
      expect(result.current.paidCategories).toEqual(["base_dues", "donation"]);

      // Subsequent intervals should not fire additional queries — markPaid cleared the interval
      const callCount = mockFrom.mock.calls.length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(9000);
      });
      expect(mockFrom.mock.calls.length).toBe(callCount);
    });

    it("filters out null categories from poll result", async () => {
      queryResult.mockImplementationOnce(() =>
        Promise.resolve({
          data: [{ category: "base_dues" }, { category: null }, { category: "rv_dues" }],
          error: null,
        }),
      );

      const { result } = renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

      const subscribeCallback = mockSubscribe.mock.calls[0][0] as (status: string, err?: Error) => void;
      subscribeCallback("CHANNEL_ERROR", new Error("transport failure"));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });

      expect(result.current.paidCategories).toEqual(["base_dues", "rv_dues"]);
    });

    it("stops polling when Realtime INSERT marks paid mid-poll", async () => {
      queryResult.mockImplementation(() => Promise.resolve({ data: [{ category: "base_dues" }], error: null }));
      renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

      const subscribeCallback = mockSubscribe.mock.calls[0][0] as (status: string, err?: Error) => void;
      subscribeCallback("CHANNEL_ERROR", new Error("transport failure"));

      // Poll once but return no rows so the markPaid path isn't triggered by polling.
      queryResult.mockImplementationOnce(() => Promise.resolve({ data: [], error: null }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      const callsAfterFirstPoll = mockFrom.mock.calls.length;

      // Now Realtime INSERT arrives — schedules a debounced fetchAllCategories.
      const onCallback = mockOn.mock.calls[0][2] as (payload: { new: { year: number | null } }) => void;
      await act(async () => {
        onCallback({ new: { year: YEAR } });
        await vi.advanceTimersByTimeAsync(500); // past debounce window
      });

      const callsAfterInsert = mockFrom.mock.calls.length;

      // Further polling intervals should NOT fire — markPaid ran via INSERT path
      await act(async () => {
        await vi.advanceTimersByTimeAsync(9000);
      });
      expect(mockFrom.mock.calls.length).toBe(callsAfterInsert);
      expect(callsAfterInsert).toBeGreaterThan(callsAfterFirstPoll);
    });

    it("logs poll error and keeps polling on next tick", async () => {
      queryResult.mockImplementationOnce(() => Promise.resolve({ data: null, error: { message: "network" } }));

      renderHook(() => usePaymentSuccess(VALID_USER_ID, YEAR));

      const subscribeCallback = mockSubscribe.mock.calls[0][0] as (status: string, err?: Error) => void;
      subscribeCallback("CHANNEL_ERROR", new Error("transport failure"));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });

      const logger = await import("@/lib/errors/logger");
      expect(vi.mocked(logger.logError)).toHaveBeenCalledWith(
        { message: "network" },
        expect.objectContaining({ action: "usePaymentSuccess.poll" }),
      );

      // Next tick still polls (not stuck after the error)
      queryResult.mockImplementationOnce(() => Promise.resolve({ data: [], error: null }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      expect(mockFrom.mock.calls.length).toBeGreaterThan(1);
    });
  });

  it("resets paid state when userId changes", async () => {
    vi.useFakeTimers();
    try {
      queryResult.mockImplementationOnce(() => Promise.resolve({ data: [{ category: "base_dues" }], error: null }));

      const { result, rerender } = renderHook(({ id }) => usePaymentSuccess(id, YEAR), {
        initialProps: { id: VALID_USER_ID },
      });

      const onCallback = mockOn.mock.calls[0][2] as (payload: { new: { year: number | null } }) => void;
      await act(async () => {
        onCallback({ new: { year: YEAR } });
        await vi.advanceTimersByTimeAsync(500);
      });
      expect(result.current.paid).toBe(true);

      // Switch to a different valid UUID
      rerender({ id: "11111111-1111-1111-1111-111111111111" });
      expect(result.current.paid).toBe(false);
      expect(result.current.paidCategories).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
});
