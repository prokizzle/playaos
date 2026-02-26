import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PresenceMember } from "@/app/(portal)/admin/checkin/types";

// Mock Supabase client
const mockSubscribe = vi.fn().mockImplementation((callback?: (status: string) => void) => {
  callback?.("SUBSCRIBED");
  return { unsubscribe: vi.fn() };
});
const mockRemoveChannel = vi.fn();

let channelHandlers: Map<string, (payload: { new: Record<string, unknown> }) => void>;

const mockOn = vi.fn().mockImplementation((_event: string, filter: { event: string }, handler: unknown) => {
  channelHandlers.set(filter.event, handler as (payload: { new: Record<string, unknown> }) => void);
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
  }),
}));

import { useRealtimeCheckin } from "./use-realtime-checkin";

const initialPresence: PresenceMember[] = [
  {
    checkinId: "c1",
    userId: "u1",
    name: "Alice Test",
    email: "alice@test.com",
    type: "general",
    checkedInAt: "2026-01-01T10:00:00Z",
    notes: null,
  },
];

const memberLookup = new Map([
  ["u1", { name: "Alice Test", email: "alice@test.com" }],
  ["u2", { name: "Bob Test", email: "bob@test.com" }],
]);

describe("useRealtimeCheckin", () => {
  beforeEach(() => {
    channelHandlers = new Map();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("initializes with provided presence data", () => {
    const { result } = renderHook(() => useRealtimeCheckin({ initialPresence, memberLookup }));

    expect(result.current.presence).toEqual(initialPresence);
    expect(result.current.presence).toHaveLength(1);
  });

  it("subscribes to checkin_log realtime channel on mount", () => {
    renderHook(() => useRealtimeCheckin({ initialPresence, memberLookup }));

    expect(mockChannel).toHaveBeenCalledWith("checkin-realtime");
    expect(mockOn).toHaveBeenCalledWith(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "checkin_log" },
      expect.any(Function),
    );
    expect(mockOn).toHaveBeenCalledWith(
      "postgres_changes",
      { event: "UPDATE", schema: "public", table: "checkin_log" },
      expect.any(Function),
    );
    expect(mockSubscribe).toHaveBeenCalled();
  });

  it("removes channel on unmount", () => {
    const { unmount } = renderHook(() => useRealtimeCheckin({ initialPresence, memberLookup }));

    unmount();

    expect(mockRemoveChannel).toHaveBeenCalled();
  });

  it("adds new presence entry on INSERT event", () => {
    const { result } = renderHook(() => useRealtimeCheckin({ initialPresence, memberLookup }));

    const insertHandler = channelHandlers.get("INSERT");
    expect(insertHandler).toBeDefined();

    act(() => {
      insertHandler?.({
        new: {
          id: "c2",
          user_id: "u2",
          type: "donation",
          checked_in_at: "2026-01-01T11:00:00Z",
          notes: "VIP",
        },
      });
    });

    expect(result.current.presence).toHaveLength(2);
    expect(result.current.presence[0]).toMatchObject({
      checkinId: "c2",
      userId: "u2",
      name: "Bob Test",
      type: "donation",
    });
  });

  it("removes presence entry on UPDATE with checked_out_at", () => {
    const { result } = renderHook(() => useRealtimeCheckin({ initialPresence, memberLookup }));

    const updateHandler = channelHandlers.get("UPDATE");
    expect(updateHandler).toBeDefined();

    act(() => {
      updateHandler?.({
        new: {
          id: "c1",
          checked_out_at: "2026-01-01T12:00:00Z",
        },
      });
    });

    expect(result.current.presence).toHaveLength(0);
  });

  it("ignores UPDATE without checked_out_at", () => {
    const { result } = renderHook(() => useRealtimeCheckin({ initialPresence, memberLookup }));

    const updateHandler = channelHandlers.get("UPDATE");

    act(() => {
      updateHandler?.({
        new: {
          id: "c1",
          checked_out_at: null,
        },
      });
    });

    expect(result.current.presence).toHaveLength(1);
  });

  it("deduplicates INSERT events (optimistic + realtime)", () => {
    const { result } = renderHook(() => useRealtimeCheckin({ initialPresence, memberLookup }));

    const insertHandler = channelHandlers.get("INSERT");

    // Simulate duplicate INSERT for same checkin ID
    act(() => {
      insertHandler?.({
        new: {
          id: "c1",
          user_id: "u1",
          type: "general",
          checked_in_at: "2026-01-01T10:00:00Z",
          notes: null,
        },
      });
    });

    expect(result.current.presence).toHaveLength(1);
  });

  it("addCheckin adds entry optimistically", () => {
    const { result } = renderHook(() => useRealtimeCheckin({ initialPresence, memberLookup }));

    act(() => {
      result.current.addCheckin({
        checkinId: "c3",
        userId: "u2",
        name: "Bob Test",
        email: "bob@test.com",
        type: "lnt",
        checkedInAt: "2026-01-01T13:00:00Z",
        notes: null,
      });
    });

    expect(result.current.presence).toHaveLength(2);
    expect(result.current.presence[0].checkinId).toBe("c3");
  });

  it("removeCheckin removes entry optimistically", () => {
    const { result } = renderHook(() => useRealtimeCheckin({ initialPresence, memberLookup }));

    act(() => {
      result.current.removeCheckin("c1");
    });

    expect(result.current.presence).toHaveLength(0);
  });

  it("resolves unknown user_id with fallback name", () => {
    const { result } = renderHook(() => useRealtimeCheckin({ initialPresence, memberLookup }));

    const insertHandler = channelHandlers.get("INSERT");

    act(() => {
      insertHandler?.({
        new: {
          id: "c4",
          user_id: "unknown-user",
          type: "general",
          checked_in_at: "2026-01-01T14:00:00Z",
          notes: null,
        },
      });
    });

    expect(result.current.presence).toHaveLength(2);
    expect(result.current.presence[0].name).toBe("Unknown");
    expect(result.current.presence[0].email).toBe("");
  });
});
