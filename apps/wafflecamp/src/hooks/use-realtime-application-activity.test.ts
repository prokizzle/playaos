vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ActivityItem } from "@/app/(portal)/admin/applications/message-actions";

// Mock Supabase client
const mockSubscribe = vi.fn().mockImplementation((callback?: (status: string) => void) => {
  callback?.("SUBSCRIBED");
  return { unsubscribe: vi.fn() };
});
const mockRemoveChannel = vi.fn();
const mockSelectSingle = vi.fn();

let channelHandlers: Map<string, (payload: { new: Record<string, unknown> }) => void>;

const mockOn = vi
  .fn()
  .mockImplementation((_event: string, filter: { event: string; table: string }, handler: unknown) => {
    const key = `${filter.table}:${filter.event}`;
    channelHandlers.set(key, handler as (payload: { new: Record<string, unknown> }) => void);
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
          single: mockSelectSingle,
        }),
      }),
    }),
  }),
}));

import { useRealtimeApplicationActivity } from "./use-realtime-application-activity";

const APPLICATION_ID = "app-123";

const initialActivity: ActivityItem[] = [
  {
    id: "a1",
    type: "audit",
    timestamp: "2026-01-15T10:00:00Z",
    action: "status_changed",
    details: { old_status: "pending", new_status: "invite_sent" },
    actor_name: "Admin Alice",
  },
];

describe("useRealtimeApplicationActivity", () => {
  beforeEach(() => {
    channelHandlers = new Map();
    vi.clearAllMocks();
    mockSelectSingle.mockResolvedValue({ data: { name: "Admin Bob" }, error: null });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("initializes with provided activity data", () => {
    const { result } = renderHook(() =>
      useRealtimeApplicationActivity({ initialActivity, applicationId: APPLICATION_ID }),
    );

    expect(result.current.activity).toEqual(initialActivity);
    expect(result.current.activity).toHaveLength(1);
  });

  it("subscribes to both audit_logs and messages tables on mount", () => {
    renderHook(() => useRealtimeApplicationActivity({ initialActivity, applicationId: APPLICATION_ID }));

    expect(mockChannel).toHaveBeenCalledWith(`application-activity-${APPLICATION_ID}`);
    expect(mockOn).toHaveBeenCalledWith(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "application_audit_logs",
        filter: `application_id=eq.${APPLICATION_ID}`,
      },
      expect.any(Function),
    );
    expect(mockOn).toHaveBeenCalledWith(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "application_messages",
        filter: `application_id=eq.${APPLICATION_ID}`,
      },
      expect.any(Function),
    );
    expect(mockSubscribe).toHaveBeenCalled();
  });

  it("removes channel on unmount", () => {
    const { unmount } = renderHook(() =>
      useRealtimeApplicationActivity({ initialActivity, applicationId: APPLICATION_ID }),
    );

    unmount();
    expect(mockRemoveChannel).toHaveBeenCalled();
  });

  it("adds new audit log entry on INSERT event", async () => {
    const { result } = renderHook(() =>
      useRealtimeApplicationActivity({ initialActivity, applicationId: APPLICATION_ID }),
    );

    const handler = channelHandlers.get("application_audit_logs:INSERT");
    expect(handler).toBeDefined();

    await act(async () => {
      handler?.({
        new: {
          id: "a2",
          action: "interview_invite_sent",
          details: { email: "test@example.com" },
          created_at: "2026-01-15T12:00:00Z",
          actor_user_id: "u-admin",
        },
      });
    });

    expect(result.current.activity).toHaveLength(2);
    expect(result.current.activity[0]).toMatchObject({
      id: "a2",
      type: "audit",
      action: "interview_invite_sent",
      actor_name: "Admin Bob",
    });
  });

  it("adds new message entry on INSERT event", async () => {
    const { result } = renderHook(() =>
      useRealtimeApplicationActivity({ initialActivity, applicationId: APPLICATION_ID }),
    );

    const handler = channelHandlers.get("application_messages:INSERT");
    expect(handler).toBeDefined();

    await act(async () => {
      handler?.({
        new: {
          id: "m1",
          direction: "outbound",
          subject: "Welcome!",
          body: "Thanks for applying.",
          from_email: "admin@wafflecamp.com",
          sent_at: "2026-01-15T13:00:00Z",
          sender_user_id: "u-admin",
        },
      });
    });

    expect(result.current.activity).toHaveLength(2);
    expect(result.current.activity[0]).toMatchObject({
      id: "m1",
      type: "message",
      direction: "outbound",
      subject: "Welcome!",
      actor_name: "Admin Bob",
    });
  });

  it("adds inbound message with from_email as actor when no sender_user_id", async () => {
    mockSelectSingle.mockResolvedValue({ data: null, error: null });

    const { result } = renderHook(() =>
      useRealtimeApplicationActivity({ initialActivity, applicationId: APPLICATION_ID }),
    );

    const handler = channelHandlers.get("application_messages:INSERT");

    await act(async () => {
      handler?.({
        new: {
          id: "m2",
          direction: "inbound",
          subject: "Re: Welcome!",
          body: "Thanks for the info.",
          from_email: "applicant@example.com",
          sent_at: "2026-01-15T14:00:00Z",
          sender_user_id: null,
        },
      });
    });

    expect(result.current.activity).toHaveLength(2);
    expect(result.current.activity[0]).toMatchObject({
      id: "m2",
      type: "message",
      direction: "inbound",
      actor_name: "applicant@example.com",
    });
  });

  it("deduplicates audit log INSERT events", async () => {
    const { result } = renderHook(() =>
      useRealtimeApplicationActivity({ initialActivity, applicationId: APPLICATION_ID }),
    );

    const handler = channelHandlers.get("application_audit_logs:INSERT");

    // Simulate duplicate INSERT for same audit log ID
    await act(async () => {
      handler?.({
        new: {
          id: "a1",
          action: "status_changed",
          details: {},
          created_at: "2026-01-15T10:00:00Z",
          actor_user_id: null,
        },
      });
    });

    expect(result.current.activity).toHaveLength(1);
  });

  it("deduplicates message INSERT events", async () => {
    const existingActivity: ActivityItem[] = [
      {
        id: "m-existing",
        type: "message",
        timestamp: "2026-01-15T10:00:00Z",
        direction: "outbound",
        subject: "Hello",
        body: "Test",
        from_email: "admin@test.com",
        actor_name: "Admin",
      },
    ];

    const { result } = renderHook(() =>
      useRealtimeApplicationActivity({ initialActivity: existingActivity, applicationId: APPLICATION_ID }),
    );

    const handler = channelHandlers.get("application_messages:INSERT");

    await act(async () => {
      handler?.({
        new: {
          id: "m-existing",
          direction: "outbound",
          subject: "Hello",
          body: "Test",
          from_email: "admin@test.com",
          sent_at: "2026-01-15T10:00:00Z",
          sender_user_id: null,
        },
      });
    });

    expect(result.current.activity).toHaveLength(1);
  });

  it("uses 'System' as actor name for audit events without actor_user_id", async () => {
    const { result } = renderHook(() =>
      useRealtimeApplicationActivity({ initialActivity: [], applicationId: APPLICATION_ID }),
    );

    const handler = channelHandlers.get("application_audit_logs:INSERT");

    await act(async () => {
      handler?.({
        new: {
          id: "a-system",
          action: "status_changed",
          details: { old_status: "pending", new_status: "approved" },
          created_at: "2026-01-15T15:00:00Z",
          actor_user_id: null,
        },
      });
    });

    expect(result.current.activity).toHaveLength(1);
    expect(result.current.activity[0].actor_name).toBe("System");
  });

  it("prepends new items to the beginning of the list", async () => {
    const { result } = renderHook(() =>
      useRealtimeApplicationActivity({ initialActivity, applicationId: APPLICATION_ID }),
    );

    const handler = channelHandlers.get("application_audit_logs:INSERT");

    await act(async () => {
      handler?.({
        new: {
          id: "a-new",
          action: "approved",
          details: {},
          created_at: "2026-01-15T16:00:00Z",
          actor_user_id: null,
        },
      });
    });

    expect(result.current.activity[0].id).toBe("a-new");
    expect(result.current.activity[1].id).toBe("a1");
  });

  // Branch: line 50 `?? "Unknown"` right side — actor_user_id set but profile.name is null
  it("uses 'Unknown' as actor name when profile has no name (line 50 ?? right branch)", async () => {
    mockSelectSingle.mockResolvedValueOnce({ data: { name: null }, error: null });

    const { result } = renderHook(() =>
      useRealtimeApplicationActivity({ initialActivity: [], applicationId: APPLICATION_ID }),
    );

    const handler = channelHandlers.get("application_audit_logs:INSERT");

    await act(async () => {
      handler?.({
        new: {
          id: "a-nullname",
          action: "status_changed",
          details: { note: "test" },
          created_at: "2026-01-15T17:00:00Z",
          actor_user_id: "u-noname",
        },
      });
    });

    expect(result.current.activity[0].actor_name).toBe("Unknown");
  });

  // Branch: line 58 `?? undefined` right side — details is null
  it("sets details to undefined when audit log details is null (line 58 ?? right branch)", async () => {
    const { result } = renderHook(() =>
      useRealtimeApplicationActivity({ initialActivity: [], applicationId: APPLICATION_ID }),
    );

    const handler = channelHandlers.get("application_audit_logs:INSERT");

    await act(async () => {
      handler?.({
        new: {
          id: "a-nodetails",
          action: "status_changed",
          details: null,
          created_at: "2026-01-15T18:00:00Z",
          actor_user_id: null,
        },
      });
    });

    expect(result.current.activity[0].details).toBeUndefined();
  });

  // Branch: line 94 `?? row.from_email` right side — sender_user_id set but profile.name is null
  it("falls back to from_email when message sender profile has no name (line 94 ?? right branch)", async () => {
    mockSelectSingle.mockResolvedValueOnce({ data: { name: null }, error: null });

    const { result } = renderHook(() =>
      useRealtimeApplicationActivity({ initialActivity: [], applicationId: APPLICATION_ID }),
    );

    const handler = channelHandlers.get("application_messages:INSERT");

    await act(async () => {
      handler?.({
        new: {
          id: "m-nullname",
          direction: "outbound",
          subject: "Test",
          body: "Body",
          from_email: "sender@wafflecamp.com",
          sent_at: "2026-01-15T19:00:00Z",
          sender_user_id: "u-noname",
        },
      });
    });

    expect(result.current.activity[0].actor_name).toBe("sender@wafflecamp.com");
  });
});
