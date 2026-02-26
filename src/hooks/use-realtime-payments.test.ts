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

let channelHandler: ((payload: { new: Record<string, unknown> }) => void) | undefined;

const mockOn = vi
  .fn()
  .mockImplementation((_event: string, _filter: { event: string; table: string }, handler: unknown) => {
    channelHandler = handler as (payload: { new: Record<string, unknown> }) => void;
    return { on: mockOn, subscribe: mockSubscribe };
  });

const mockChannel = vi.fn().mockReturnValue({
  on: mockOn,
  subscribe: mockSubscribe,
});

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
      }),
    }),
  }),
}));

import { useRealtimePayments } from "./use-realtime-payments";

const YEAR = 2026;

const initialTransactions: PaymentTransaction[] = [
  {
    id: "tx-1",
    date: "2026-01-15",
    memberName: "Alice",
    memberEmail: "alice@example.com",
    description: "Base dues",
    duesType: "base_dues",
    amount: 500,
    paymentMethod: "givebutter",
    status: "completed",
    paidByName: null,
  },
];

const initialStats: PaymentStats = {
  totalCollected: 500,
  transactionCount: 1,
  uniqueMembers: 1,
};

const initialMemberIds = ["user-alice"];

describe("useRealtimePayments", () => {
  beforeEach(() => {
    channelHandler = undefined;
    vi.clearAllMocks();
    // Default: profile fetch returns a name, payment fetch returns details
    mockSingle
      .mockResolvedValueOnce({ data: { name: "Bob", email: "bob@example.com" }, error: null }) // member profile
      .mockResolvedValueOnce({ data: { name: "Admin" }, error: null }) // paid_by profile
      .mockResolvedValueOnce({
        data: { payment_date: "2026-02-01", payment_method: "givebutter", payment_status: "completed" },
        error: null,
      }); // payment
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("initializes with provided transaction data and stats", () => {
    const { result } = renderHook(() =>
      useRealtimePayments({ initialTransactions, initialStats, initialMemberIds, year: YEAR }),
    );

    expect(result.current.transactions).toEqual(initialTransactions);
    expect(result.current.stats).toEqual(initialStats);
  });

  it("subscribes to dues_payments INSERT on mount", () => {
    renderHook(() => useRealtimePayments({ initialTransactions, initialStats, initialMemberIds, year: YEAR }));

    expect(mockChannel).toHaveBeenCalledWith("payments-realtime");
    expect(mockOn).toHaveBeenCalledWith(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "dues_payments" },
      expect.any(Function),
    );
    expect(mockSubscribe).toHaveBeenCalled();
  });

  it("removes channel on unmount", () => {
    const { unmount } = renderHook(() =>
      useRealtimePayments({ initialTransactions, initialStats, initialMemberIds, year: YEAR }),
    );

    unmount();
    expect(mockRemoveChannel).toHaveBeenCalled();
  });

  it("adds new transaction on INSERT event", async () => {
    const { result } = renderHook(() =>
      useRealtimePayments({ initialTransactions, initialStats, initialMemberIds, year: YEAR }),
    );

    expect(channelHandler).toBeDefined();

    await act(async () => {
      channelHandler?.({
        new: {
          id: "tx-2",
          user_id: "user-bob",
          paid_by_user_id: "user-admin",
          description: "RV 30A",
          dues_type: "rv_30amp",
          total: 200,
          created_at: "2026-02-01T12:00:00Z",
          year: 2026,
          payment_id: "pay-1",
        },
      });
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
      status: "completed",
    });
  });

  it("filters out INSERT events from different years", async () => {
    const { result } = renderHook(() =>
      useRealtimePayments({ initialTransactions, initialStats, initialMemberIds, year: YEAR }),
    );

    await act(async () => {
      channelHandler?.({
        new: {
          id: "tx-old",
          user_id: "user-x",
          description: "Old payment",
          dues_type: "base_dues",
          total: 100,
          created_at: "2025-06-01T12:00:00Z",
          year: 2025,
          payment_id: null,
          paid_by_user_id: null,
        },
      });
    });

    expect(result.current.transactions).toHaveLength(1);
    expect(result.current.stats.transactionCount).toBe(1);
  });

  it("deduplicates INSERT events with same ID", async () => {
    const { result } = renderHook(() =>
      useRealtimePayments({ initialTransactions, initialStats, initialMemberIds, year: YEAR }),
    );

    // Send a duplicate of an existing transaction
    await act(async () => {
      channelHandler?.({
        new: {
          id: "tx-1",
          user_id: "user-alice",
          description: "Base dues",
          dues_type: "base_dues",
          total: 500,
          created_at: "2026-01-15T00:00:00Z",
          year: 2026,
          payment_id: null,
          paid_by_user_id: null,
        },
      });
    });

    expect(result.current.transactions).toHaveLength(1);
  });

  it("updates stats on new transaction from new member", async () => {
    const { result } = renderHook(() =>
      useRealtimePayments({ initialTransactions, initialStats, initialMemberIds, year: YEAR }),
    );

    await act(async () => {
      channelHandler?.({
        new: {
          id: "tx-3",
          user_id: "user-bob",
          description: "Donation",
          dues_type: "donation",
          total: 300,
          created_at: "2026-02-05T12:00:00Z",
          year: 2026,
          payment_id: null,
          paid_by_user_id: null,
        },
      });
    });

    expect(result.current.stats.totalCollected).toBe(800);
    expect(result.current.stats.transactionCount).toBe(2);
    expect(result.current.stats.uniqueMembers).toBe(2);
  });

  it("does not increment uniqueMembers for existing member", async () => {
    const { result } = renderHook(() =>
      useRealtimePayments({ initialTransactions, initialStats, initialMemberIds, year: YEAR }),
    );

    await act(async () => {
      channelHandler?.({
        new: {
          id: "tx-4",
          user_id: "user-alice",
          description: "Extra payment",
          dues_type: "other",
          total: 50,
          created_at: "2026-02-06T12:00:00Z",
          year: 2026,
          payment_id: null,
          paid_by_user_id: null,
        },
      });
    });

    expect(result.current.stats.totalCollected).toBe(550);
    expect(result.current.stats.transactionCount).toBe(2);
    expect(result.current.stats.uniqueMembers).toBe(1);
  });

  it("prepends new transactions to the beginning of the list", async () => {
    const { result } = renderHook(() =>
      useRealtimePayments({ initialTransactions, initialStats, initialMemberIds, year: YEAR }),
    );

    await act(async () => {
      channelHandler?.({
        new: {
          id: "tx-5",
          user_id: "user-charlie",
          description: "New payment",
          dues_type: "base_dues",
          total: 500,
          created_at: "2026-02-08T12:00:00Z",
          year: 2026,
          payment_id: null,
          paid_by_user_id: null,
        },
      });
    });

    expect(result.current.transactions[0].id).toBe("tx-5");
    expect(result.current.transactions[1].id).toBe("tx-1");
  });

  it("uses 'Unknown' for transactions without user_id", async () => {
    mockSingle.mockReset();

    const { result } = renderHook(() =>
      useRealtimePayments({ initialTransactions, initialStats, initialMemberIds, year: YEAR }),
    );

    await act(async () => {
      channelHandler?.({
        new: {
          id: "tx-anon",
          user_id: null,
          description: "Anonymous donation",
          dues_type: "donation",
          total: 100,
          created_at: "2026-02-07T12:00:00Z",
          year: 2026,
          payment_id: null,
          paid_by_user_id: null,
        },
      });
    });

    expect(result.current.transactions[0].memberName).toBe("Unknown");
    expect(result.current.transactions[0].memberEmail).toBe("");
  });

  it("falls back to created_at when no payment_id", async () => {
    mockSingle.mockReset();
    mockSingle.mockResolvedValueOnce({ data: { name: "Dan", email: "dan@test.com" }, error: null });

    const { result } = renderHook(() =>
      useRealtimePayments({ initialTransactions, initialStats, initialMemberIds, year: YEAR }),
    );

    await act(async () => {
      channelHandler?.({
        new: {
          id: "tx-manual",
          user_id: "user-dan",
          description: "Manual entry",
          dues_type: "base_dues",
          total: 500,
          created_at: "2026-02-08T15:00:00Z",
          year: 2026,
          payment_id: null,
          paid_by_user_id: null,
        },
      });
    });

    expect(result.current.transactions[0].date).toBe("2026-02-08T15:00:00Z");
    expect(result.current.transactions[0].paymentMethod).toBe("unknown");
  });
});
