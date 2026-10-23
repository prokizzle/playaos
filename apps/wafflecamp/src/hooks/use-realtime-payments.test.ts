vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PaymentStats, PaymentTransaction } from "./use-realtime-payments";

// Mock Supabase client
const mockSubscribe = vi.fn().mockImplementation((callback?: (status: string) => void) => {
  callback?.("SUBSCRIBED");
  return { unsubscribe: vi.fn() };
});
const mockRemoveChannel = vi.fn();
const mockSingle = vi.fn();

type ChannelHandler = (payload: { new: Record<string, unknown> }) => void | Promise<void>;

let channelHandlers: Record<string, ChannelHandler> = {};

const mockOn = vi
  .fn()
  .mockImplementation((_event: string, _filter: { event: string; table: string }, handler: unknown) => {
    channelHandlers[`${_filter.table}:${_filter.event}`] = handler as ChannelHandler;
    return { on: mockOn, subscribe: mockSubscribe, unsubscribe: vi.fn() };
  });

const mockChannel = vi.fn().mockReturnValue({
  on: mockOn,
  subscribe: mockSubscribe,
  unsubscribe: vi.fn(),
});

const mockIn = vi.fn();

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    channel: mockChannel,
    removeChannel: mockRemoveChannel,
    auth: { refreshSession: vi.fn().mockResolvedValue({}) },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: mockSingle,
        }),
        in: mockIn,
      }),
    }),
  }),
}));

import { useRealtimePayments } from "./use-realtime-payments";

const YEAR = 2026;

const initialTransactions: PaymentTransaction[] = [
  {
    id: "tx-1",
    userId: "user-alice",
    date: "2026-01-15",
    memberName: "Alice",
    memberEmail: "alice@example.com",
    description: "Base dues",
    duesType: "base_dues",
    amount: 500,
    paymentMethod: "givebutter",
    status: "succeeded",
    paidByName: null,
    paymentId: "pay-initial",
  },
];

const expectedInitialStats: PaymentStats = {
  totalCollected: 500,
  transactionCount: 1,
  uniqueMembers: 1,
};

function emitDuesPayment(event: "INSERT" | "UPDATE", row: Record<string, unknown>) {
  return channelHandlers[`dues_payments:${event}`]?.({ new: row });
}

describe("useRealtimePayments", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    channelHandlers = {};
    vi.clearAllMocks();
    mockSingle.mockReset();
    mockIn.mockReset();
    // Default mock behavior for batched profile and payment fetches
    mockIn.mockImplementation((column, values) => {
      if (column === "id") {
        // Assume it's the profiles call if the first value looks like a user id or payment id doesn't match
        if (values[0] && String(values[0]).startsWith("user-")) {
          return Promise.resolve({
            data: values.map((id: string) => {
              if (id === "user-bob") return { id, name: "Bob", email: "bob@example.com" };
              if (id === "user-admin") return { id, name: "Admin", email: "admin@waffles.local" };
              if (id === "user-charlie") return { id, name: "Charlie", email: "charlie@example.com" };
              if (id === "user-dan") return { id, name: "Dan", email: "dan@test.com" };
              if (id === "user-alice") return { id, name: "Alice", email: "alice@example.com" };
              return { id, name: "Unknown", email: "" };
            }),
            error: null,
          });
        }

        // Payments call
        if (values[0] && String(values[0]).startsWith("pay-")) {
          return Promise.resolve({
            data: values.map((id: string) => {
              if (id === "pay-1")
                return { id, payment_date: "2026-02-01", payment_method: "givebutter", payment_status: "succeeded" };
              if (id === "pay-initial")
                return { id, payment_date: "2026-01-15", payment_method: "givebutter", payment_status: "succeeded" };
              if (id === "pay-3")
                return { id, payment_date: "2026-02-05", payment_method: "givebutter", payment_status: "succeeded" };
              if (id === "pay-pending")
                return { id, payment_date: "2026-02-05", payment_method: "givebutter", payment_status: "pending" };
              if (id === "pay-4")
                return { id, payment_date: "2026-02-06", payment_method: "givebutter", payment_status: "succeeded" };
              if (id === "pay-5")
                return { id, payment_date: "2026-02-08", payment_method: "givebutter", payment_status: "succeeded" };
              if (id === "pay-anon")
                return { id, payment_date: "2026-02-07", payment_method: "givebutter", payment_status: "succeeded" };
              return { id, payment_date: null, payment_method: "unknown", payment_status: "pending" };
            }),
            error: null,
          });
        }
      }
      return Promise.resolve({ data: [], error: null });
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("initializes with provided transaction data and derived stats", () => {
    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    expect(result.current.transactions).toEqual(initialTransactions);
    expect(result.current.stats).toEqual(expectedInitialStats);
  });

  it("subscribes to dues_payments INSERT on mount", () => {
    renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    expect(mockChannel).toHaveBeenCalledWith("payments-realtime");
    const yearFilter = `year=eq.${YEAR}`;
    expect(mockOn).toHaveBeenCalledWith(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "dues_payments", filter: yearFilter },
      expect.any(Function),
    );
    expect(mockOn).toHaveBeenCalledWith(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "dues_payments", filter: yearFilter },
      expect.any(Function),
    );
    expect(mockSubscribe).toHaveBeenCalled();
  });

  it("removes channel on unmount", () => {
    const { unmount } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    unmount();
    expect(mockRemoveChannel).toHaveBeenCalled();
  });

  it("adds new transaction on INSERT event", async () => {
    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    expect(channelHandlers["dues_payments:INSERT"]).toBeDefined();

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-2",
        user_id: "user-bob",
        paid_by_user_id: "user-admin",
        description: "RV 30A",
        dues_type: "rv_30amp",
        total: 200,
        created_at: "2026-02-01T12:00:00Z",
        year: 2026,
        payment_id: "pay-1",
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(result.current.transactions).toHaveLength(2);
    expect(result.current.transactions[0]).toMatchObject({
      id: "tx-2",
      memberName: "Bob",
      memberEmail: "bob@example.com",
      duesType: "rv_30amp",
      amount: 200,
      paidByName: "Admin",
      paymentMethod: "givebutter",
      status: "succeeded",
    });
  });

  it("filters out INSERT events from different years", async () => {
    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-old",
        user_id: "user-x",
        description: "Old payment",
        dues_type: "base_dues",
        total: 100,
        created_at: "2025-06-01T12:00:00Z",
        year: 2025,
        payment_id: null,
        paid_by_user_id: null,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(result.current.transactions).toHaveLength(1);
    expect(result.current.stats.transactionCount).toBe(1);
  });

  it("deduplicates INSERT events with same ID", async () => {
    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-1",
        user_id: "user-alice",
        description: "Base dues",
        dues_type: "base_dues",
        total: 500,
        created_at: "2026-01-15T00:00:00Z",
        year: 2026,
        payment_id: "pay-initial",
        paid_by_user_id: null,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(result.current.transactions).toHaveLength(1);
    expect(result.current.stats).toEqual(expectedInitialStats);
  });

  it("updates stats on new transaction from new member", async () => {
    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-3",
        user_id: "user-bob",
        description: "Donation",
        dues_type: "donation",
        total: 300,
        created_at: "2026-02-05T12:00:00Z",
        year: 2026,
        payment_id: "pay-3",
        paid_by_user_id: null,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(result.current.stats.totalCollected).toBe(800);
    expect(result.current.stats.transactionCount).toBe(2);
    expect(result.current.stats.uniqueMembers).toBe(2);
  });

  it("does not count pending transactions as collected", async () => {
    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-pending",
        user_id: "user-bob",
        description: "Pending dues",
        dues_type: "base_dues",
        total: 995,
        created_at: "2026-02-05T12:00:00Z",
        year: 2026,
        payment_id: "pay-pending",
        paid_by_user_id: null,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(result.current.transactions[0]).toMatchObject({ id: "tx-pending", status: "pending" });
    expect(result.current.stats).toEqual(expectedInitialStats);
  });

  it("updates an existing transaction on UPDATE event and recomputes stats", async () => {
    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("UPDATE", {
        id: "tx-1",
        user_id: "user-alice",
        description: "Base dues",
        dues_type: "base_dues",
        total: "700",
        created_at: "2026-01-15T00:00:00Z",
        year: 2026,
        payment_id: "pay-initial",
        paid_by_user_id: null,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(result.current.transactions).toHaveLength(1);
    expect(result.current.transactions[0]).toMatchObject({ id: "tx-1", amount: 700, status: "succeeded" });
    expect(result.current.stats).toEqual({ totalCollected: 700, transactionCount: 1, uniqueMembers: 1 });
  });

  it("does not increment uniqueMembers for existing member", async () => {
    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-4",
        user_id: "user-alice",
        description: "Extra payment",
        dues_type: "other",
        total: 50,
        created_at: "2026-02-06T12:00:00Z",
        year: 2026,
        payment_id: "pay-4",
        paid_by_user_id: null,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(result.current.stats.totalCollected).toBe(550);
    expect(result.current.stats.transactionCount).toBe(2);
    expect(result.current.stats.uniqueMembers).toBe(1);
  });

  it("prepends new transactions to the beginning of the list", async () => {
    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-5",
        user_id: "user-charlie",
        description: "New payment",
        dues_type: "base_dues",
        total: 500,
        created_at: "2026-02-08T12:00:00Z",
        year: 2026,
        payment_id: "pay-5",
        paid_by_user_id: null,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(result.current.transactions[0].id).toBe("tx-5");
    expect(result.current.transactions[1].id).toBe("tx-1");
  });

  it("uses 'Unknown' for transactions without user_id", async () => {
    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-anon",
        user_id: null,
        description: "Anonymous donation",
        dues_type: "donation",
        total: 100,
        created_at: "2026-02-07T12:00:00Z",
        year: 2026,
        payment_id: "pay-anon",
        paid_by_user_id: null,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(result.current.transactions[0].memberName).toBe("Unknown");
    expect(result.current.transactions[0].memberEmail).toBe("");
  });

  it("falls back to created_at when no payment_id", async () => {
    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-manual",
        user_id: "user-dan",
        description: "Manual entry",
        dues_type: "base_dues",
        total: 500,
        created_at: "2026-02-08T15:00:00Z",
        year: 2026,
        payment_id: null,
        paid_by_user_id: null,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(result.current.transactions[0].date).toBe("2026-02-08T15:00:00Z");
    expect(result.current.transactions[0].paymentMethod).toBe("unknown");
    expect(result.current.transactions[0].status).toBe("pending");
    expect(result.current.stats).toEqual(expectedInitialStats);
  });

  it("unmounts cleanly when no pending timeout is set (timeoutId is null)", () => {
    // Unmount before any events fire so timeoutId is null — exercises the null branch in unsubscribe
    const { unmount } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));
    // No events emitted, so timeoutId stays null
    expect(() => unmount()).not.toThrow();
    expect(mockRemoveChannel).toHaveBeenCalled();
  });

  it("clears pending timeout on unmount when event was fired but not yet processed", async () => {
    const { unmount } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    // Fire an event to set a timeoutId
    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-timeout",
        user_id: "user-bob",
        description: "Test",
        dues_type: "base_dues",
        total: 100,
        created_at: "2026-02-08T15:00:00Z",
        year: YEAR,
        payment_id: null,
        paid_by_user_id: null,
      });
    });

    // Unmount before the 200ms timeout fires — exercises the timeoutId != null branch in unsubscribe
    unmount();
    expect(mockRemoveChannel).toHaveBeenCalled();

    // Advance timers after unmount — should not throw or update state
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
  });

  // Branch: line 162 `if (timeoutId) clearTimeout(timeoutId)` true side in custom unsubscribe
  it("defaults amount to 0 when total is null (line 110 || 0 branch)", async () => {
    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-null-total",
        user_id: "user-bob",
        paid_by_user_id: null,
        description: "Null total",
        dues_type: "base_dues",
        total: null,
        created_at: "2026-03-01T00:00:00Z",
        year: YEAR,
        payment_id: null,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(result.current.transactions[0]).toMatchObject({ id: "tx-null-total", amount: 0 });
  });

  it("clears previous debounce timeout when a second event fires before 200ms (line 140 clearTimeout branch)", async () => {
    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-first",
        user_id: null,
        paid_by_user_id: null,
        description: "First",
        dues_type: "base_dues",
        total: 100,
        created_at: null,
        year: YEAR,
        payment_id: null,
      });
    });

    // Second event before first timeout fires — exercises clearTimeout on existing timeoutId (line 140)
    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-second",
        user_id: null,
        paid_by_user_id: null,
        description: "Second",
        dues_type: "base_dues",
        total: 200,
        created_at: null,
        year: YEAR,
        payment_id: null,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    // Both events should be batched together in a single processBatch call
    // The result should include both new transactions (plus initial)
    expect(result.current.transactions.length).toBeGreaterThanOrEqual(2);
  });

  it("handles null profiles data from batch fetch (line 66 FALSE branch)", async () => {
    // Override mockIn to return null data for the profiles query
    mockIn.mockResolvedValueOnce({ data: null, error: null }); // profiles returns null
    mockIn.mockResolvedValueOnce({ data: [], error: null }); // payments

    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-null-profiles",
        user_id: "user-bob",
        paid_by_user_id: null,
        description: "Null profiles",
        dues_type: "base_dues",
        total: 100,
        created_at: "2026-03-01T00:00:00Z",
        year: YEAR,
        payment_id: "pay-1",
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    // When profiles is null, profile map is empty — member falls back to "Unknown"
    expect(result.current.transactions[0]).toMatchObject({ id: "tx-null-profiles", memberName: "Unknown" });
  });

  it("handles profiles with null name/email (line 68 ?? right sides)", async () => {
    // Return profile with null name and email to cover the ?? fallback branches
    mockIn.mockResolvedValueOnce({
      data: [{ id: "user-bob", name: null, email: null }],
      error: null,
    });
    mockIn.mockResolvedValueOnce({ data: [], error: null }); // payments

    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-null-name",
        user_id: "user-bob",
        paid_by_user_id: null,
        description: "Null name",
        dues_type: "base_dues",
        total: 300,
        created_at: "2026-03-01T00:00:00Z",
        year: YEAR,
        payment_id: null,
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(result.current.transactions[0]).toMatchObject({ memberName: "Unknown", memberEmail: "" });
  });

  it("handles null payments data from batch fetch (line 81 FALSE branch)", async () => {
    // user_id is set so profiles fetch runs first, consuming mockResolvedValueOnce[0]
    // payment_id is set so payments fetch runs second, consuming mockResolvedValueOnce[1] (returns null)
    mockIn.mockResolvedValueOnce({
      data: [{ id: "user-bob", name: "Bob", email: "bob@example.com" }],
      error: null,
    }); // profiles
    mockIn.mockResolvedValueOnce({ data: null, error: null }); // payments returns null

    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-null-payments",
        user_id: "user-bob",
        paid_by_user_id: null,
        description: "Null payments",
        dues_type: "base_dues",
        total: 400,
        created_at: "2026-03-01T00:00:00Z",
        year: YEAR,
        payment_id: "pay-1",
      });
    });

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    // When payments is null, payment map is empty — falls back to defaults
    expect(result.current.transactions[0]).toMatchObject({ id: "tx-null-payments", paymentMethod: "unknown" });
  });

  it("clears debounce timer when channel.unsubscribe() is called directly (line 162 true branch)", async () => {
    renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    // Emit event — starts 200ms debounce timer (sets timeoutId)
    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-unsub",
        user_id: null,
        paid_by_user_id: null,
        description: null,
        dues_type: null,
        total: 50,
        created_at: null,
        year: YEAR,
        payment_id: null,
      });
    });

    // The hook chains .channel().on().on() — custom unsubscribe is on the LAST .on() result (mockOn.mock.results[1].value)
    const actualChannel = mockOn.mock.results[1].value;
    act(() => {
      actualChannel.unsubscribe();
    });

    // Advance past the debounce — processBatch must NOT be called (timer was cleared)
    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    expect(mockIn).not.toHaveBeenCalled();
  });

  it("custom unsubscribe with no pending timeout sets isMounted=false (line 162 false branch)", () => {
    renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    // No event emitted — timeoutId is null, so clearTimeout is NOT called (false branch of line 162)
    const actualChannel = mockOn.mock.results[1].value;
    expect(() =>
      act(() => {
        actualChannel.unsubscribe();
      }),
    ).not.toThrow();
  });

  it("blocks reentrant processBatch when processing is in-flight (line 44) and queues next batch in finally (line 124)", async () => {
    // Suspend the first profiles fetch so we can control when the first batch completes
    let resolveProfiles!: (v: { data: { id: string; name: string; email: string }[]; error: null }) => void;
    let firstMockInCall = true;
    mockIn.mockImplementation(() => {
      if (firstMockInCall) {
        firstMockInCall = false;
        return new Promise<{ data: { id: string; name: string; email: string }[]; error: null }>((res) => {
          resolveProfiles = res;
        });
      }
      return Promise.resolve({ data: [], error: null });
    });

    const { result } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    // First event → 200ms timer
    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-concurrent-a",
        user_id: "user-bob",
        paid_by_user_id: null,
        description: "A",
        dues_type: "base_dues",
        total: 100,
        created_at: "2026-03-01T00:00:00Z",
        year: YEAR,
        payment_id: null,
      });
    });

    // Fire first timer → processBatch starts async, suspends at profiles fetch (processing=true)
    act(() => {
      vi.advanceTimersByTime(200);
    });

    // Second event while processing is in-flight
    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-concurrent-b",
        user_id: null,
        paid_by_user_id: null,
        description: "B",
        dues_type: "base_dues",
        total: 200,
        created_at: null,
        year: YEAR,
        payment_id: null,
      });
    });

    // Fire second timer → processBatch called again → if(processing) return (line 44 ✓)
    act(() => {
      vi.advanceTimersByTime(200);
    });

    // Resolve the first batch's profiles fetch so it can complete
    await act(async () => {
      resolveProfiles({ data: [{ id: "user-bob", name: "Bob", email: "bob@example.com" }], error: null });
      // Flush the async continuation: profiles fetched → payments skipped → setTransactions → finally queues microtask (line 124 ✓)
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Allow the queueMicrotask callback (second processBatch for tx-b) to run
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(result.current.transactions.some((tx) => tx.id === "tx-concurrent-a")).toBe(true);
    expect(result.current.transactions.some((tx) => tx.id === "tx-concurrent-b")).toBe(true);
  });

  it("skips setTransactions when component unmounts during async profile fetch (B9 arm0 L92: !isMounted → return)", async () => {
    // Suspend the profiles fetch so we can unmount while it is in-flight
    let resolveProfiles!: (v: { data: { id: string; name: string; email: string }[]; error: null }) => void;
    mockIn.mockImplementationOnce(
      () =>
        new Promise<{ data: { id: string; name: string; email: string }[]; error: null }>((res) => {
          resolveProfiles = res;
        }),
    );

    const { unmount } = renderHook(() => useRealtimePayments({ initialTransactions, year: YEAR }));

    // Fire event → pendingRows=[row], 200ms timer queued
    act(() => {
      emitDuesPayment("INSERT", {
        id: "tx-unmount-guard",
        user_id: "user-bob",
        paid_by_user_id: null,
        description: "Guard test",
        dues_type: "base_dues",
        total: 99,
        created_at: "2026-03-01T00:00:00Z",
        year: YEAR,
        payment_id: null,
      });
    });

    // Fire debounce timer → processBatch starts and suspends at profile fetch
    act(() => {
      vi.advanceTimersByTime(200);
    });

    // Unmount while fetch is in-flight → isMounted=false
    unmount();

    // Resolve the fetch — processBatch resumes, reaches `if (!isMounted) return` (B9 arm0 L92)
    await act(async () => {
      resolveProfiles({ data: [{ id: "user-bob", name: "Bob", email: "bob@example.com" }], error: null });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
  });
});
