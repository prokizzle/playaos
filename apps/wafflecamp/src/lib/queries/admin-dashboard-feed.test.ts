import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import type { Database } from "@/types/database";

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

import {
  buildActivitySubtitle,
  fetchAdminActivityFeed,
  fetchAdminCelebrations,
  formatActivitySummary,
  shouldKeepActivityRow,
} from "./admin-dashboard-feed";

type Client = SupabaseClient<Database>;

describe("formatActivitySummary (rewritten)", () => {
  it("formats application_started", () => {
    const result = formatActivitySummary("application_started", {}, "Alice", "Alice", null);
    expect(result).toEqual({ summary: "Started an application", detail: "Alice" });
  });

  it("formats status_changed → pending as Application submitted", () => {
    const result = formatActivitySummary(
      "status_changed",
      { old_status: "draft", new_status: "pending" },
      "Alice",
      "Alice",
      null,
    );
    expect(result).toEqual({ summary: "Application submitted", detail: "Alice" });
  });

  it("formats interview_invite_sent", () => {
    const result = formatActivitySummary("interview_invite_sent", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Awaiting interview scheduling", detail: "Alice" });
  });

  it("formats interview_scheduled with admin actor", () => {
    const result = formatActivitySummary("interview_scheduled", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Interview scheduled", detail: "Alice · Bob" });
  });

  it("formats interview_completed", () => {
    const result = formatActivitySummary("interview_completed", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Interview completed", detail: "Alice · Bob" });
  });

  it("formats interviewer_assigned with resolved name", () => {
    const result = formatActivitySummary("interviewer_assigned", {}, "Alice", "Bob", "Cara");
    expect(result).toEqual({ summary: "Interviewer assigned: Cara", detail: "Alice · Bob" });
  });

  it("formats interviewer_assigned without resolved name", () => {
    const result = formatActivitySummary("interviewer_assigned", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Interviewer assigned", detail: "Alice · Bob" });
  });

  it("formats interviewer_changed with resolved name", () => {
    const result = formatActivitySummary("interviewer_changed", {}, "Alice", "Bob", "Cara");
    expect(result).toEqual({ summary: "Interviewer changed to Cara", detail: "Alice · Bob" });
  });

  it("formats interviewer_unassigned", () => {
    const result = formatActivitySummary("interviewer_unassigned", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Interviewer removed", detail: "Alice · Bob" });
  });

  it("formats approved", () => {
    const result = formatActivitySummary("approved", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Approved", detail: "Alice · Bob" });
  });

  it("formats waitlisted without reason", () => {
    const result = formatActivitySummary("waitlisted", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Waitlisted", detail: "Alice" });
  });

  it("formats waitlisted with reason in details", () => {
    const result = formatActivitySummary("waitlisted", { reason: "capacity" }, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Waitlisted", detail: "Alice · capacity" });
  });

  it("formats rejected", () => {
    const result = formatActivitySummary("rejected", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Not admitted", detail: "Alice · Bob" });
  });

  it("formats note_added", () => {
    const result = formatActivitySummary("note_added", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Note added", detail: "Alice · Bob" });
  });

  it("formats message_sent", () => {
    const result = formatActivitySummary("message_sent", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Outbound message", detail: "Alice · Bob" });
  });

  it("formats message_received (applicant-initiated)", () => {
    const result = formatActivitySummary("message_received", {}, "Alice", "Alice", null);
    expect(result).toEqual({ summary: "Inbound message", detail: "Alice" });
  });

  it("formats red_flag_added", () => {
    const result = formatActivitySummary("red_flag_added", {}, "Alice", "Bob", null);
    expect(result).toEqual({ summary: "Flag raised", detail: "Alice · Bob" });
  });

  it("falls back for unexpected status_changed transitions", () => {
    const result = formatActivitySummary(
      "status_changed",
      { old_status: "interviewed", new_status: "totally_new" },
      "Alice",
      "Bob",
      null,
    );
    expect(result.summary).toBe("Alice: interviewed → totally_new");
    expect(result.detail).toBe("Bob");
  });

  it("falls back for unknown actions", () => {
    const result = formatActivitySummary("mystery_action", {}, "Alice", "Bob", null);
    expect(result.summary).toBe("Alice — mystery action");
    expect(result.detail).toBe("Bob");
  });
});

// ---------------------------------------------------------------------------
// helpers to build supabase mock for fetchAdminActivityFeed
// ---------------------------------------------------------------------------

function _buildActivityFeedMock(rows: unknown[], actorProfiles: unknown[] = []) {
  const profilesSelect = vi.fn().mockReturnValue({
    in: vi.fn().mockResolvedValue({ data: actorProfiles, error: null }),
  });

  const auditChain: Record<string, ReturnType<typeof vi.fn>> = {};
  auditChain.select = vi.fn(() => auditChain);
  auditChain.eq = vi.fn(() => auditChain);
  auditChain.order = vi.fn(() => auditChain);
  auditChain.limit = vi.fn(() => Promise.resolve({ data: rows, error: null }));

  return {
    from: vi.fn((table: string) => {
      if (table === "application_audit_logs") return auditChain;
      if (table === "profiles") return { select: profilesSelect };
      throw new Error(`unexpected table: ${table}`);
    }),
  } as unknown as Client;
}

describe("fetchAdminActivityFeed", () => {
  it("filters audit logs by application year in the query", async () => {
    const eqSpy = vi.fn();
    const auditChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      order: ReturnType<typeof vi.fn>;
      limit: ReturnType<typeof vi.fn>;
    };
    auditChain.select = vi.fn(() => auditChain);
    auditChain.eq = eqSpy.mockImplementation(() => auditChain);
    auditChain.order = vi.fn(() => auditChain);
    auditChain.limit = vi.fn(() => Promise.resolve({ data: [], error: null }));
    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === "application_audit_logs") {
          return auditChain;
        }
        throw new Error(`unexpected table ${table}`);
      }),
    } as unknown as Client;

    await fetchAdminActivityFeed(mockSupabase, 2026);

    expect(eqSpy).toHaveBeenCalledWith("application.year", 2026);
  });

  it("maps audit rows into activity items and resolves actor names", async () => {
    const auditRows = [
      {
        id: "audit-1",
        action: "status_changed",
        actor_user_id: "actor-1",
        created_at: "2026-05-01T10:00:00.000Z",
        details: { old_status: "draft", new_status: "pending" },
        application: { id: "app-1", profile: { name: "Taylor" } },
      },
      {
        id: "audit-2",
        action: "message_sent",
        actor_user_id: null,
        created_at: "2026-05-01T09:00:00.000Z",
        details: {},
        application: { id: "app-2", profile: { name: null } },
      },
    ];

    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === "application_audit_logs") {
          const chain = {} as {
            select: ReturnType<typeof vi.fn>;
            eq: ReturnType<typeof vi.fn>;
            order: ReturnType<typeof vi.fn>;
            limit: ReturnType<typeof vi.fn>;
          };
          chain.select = vi.fn(() => chain);
          chain.eq = vi.fn(() => chain);
          chain.order = vi.fn(() => chain);
          chain.limit = vi.fn(() => Promise.resolve({ data: auditRows, error: null }));
          return chain;
        }
        if (table === "profiles") {
          const chain = {} as { select: ReturnType<typeof vi.fn>; in: ReturnType<typeof vi.fn> };
          chain.select = vi.fn(() => chain);
          chain.in = vi.fn(() => Promise.resolve({ data: [{ id: "actor-1", name: "Jordan" }], error: null }));
          return chain;
        }
        throw new Error(`unexpected table ${table}`);
      }),
    } as unknown as Client;

    const items = await fetchAdminActivityFeed(mockSupabase, 2026, 10);

    expect(items).toHaveLength(2);
    expect(items[0]).toEqual(
      expect.objectContaining({
        id: "audit-1",
        summary: "Application submitted",
        detail: "Taylor",
        href: "/admin/applications/app-1",
      }),
    );
    expect(items[1]).toEqual(
      expect.objectContaining({
        id: "audit-2",
        summary: "Outbound message",
        detail: "Applicant",
      }),
    );
  });

  it("returns empty array and logs when audit query fails", async () => {
    const mockSupabase = {
      from: vi.fn(() => {
        const chain = {} as {
          select: ReturnType<typeof vi.fn>;
          eq: ReturnType<typeof vi.fn>;
          order: ReturnType<typeof vi.fn>;
          limit: ReturnType<typeof vi.fn>;
        };
        chain.select = vi.fn(() => chain);
        chain.eq = vi.fn(() => chain);
        chain.order = vi.fn(() => chain);
        chain.limit = vi.fn(() => Promise.resolve({ data: null, error: new Error("audit failed") }));
        return chain;
      }),
    } as unknown as Client;

    const items = await fetchAdminActivityFeed(mockSupabase, 2026);
    expect(items).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// helpers to build supabase mock for fetchAdminCelebrations
// ---------------------------------------------------------------------------

function _buildCelebrationsMock({
  approvals = [] as unknown[],
  payments = [] as unknown[],
  approvedCount = 0,
  attendeeCount = 0,
  unpaidAttendeeCount = 0,
  higherTierCount = 0,
} = {}) {
  // applications table handles two call patterns:
  //   1. list: select().eq("status").eq("year").not().order().limit() → { data: approvals }
  //   2. count: select("*", {head}).eq("status").eq("year") → { count: approvedCount }
  const approvalsChain: Record<string, ReturnType<typeof vi.fn>> = {};
  let appHeadMode = false;
  approvalsChain.select = vi.fn((_: string, opts?: Record<string, unknown>) => {
    appHeadMode = Boolean(opts?.head);
    return approvalsChain;
  });
  approvalsChain.eq = vi.fn((field: string) => {
    if (appHeadMode && field === "year") {
      appHeadMode = false;
      return Promise.resolve({ count: approvedCount, error: null });
    }
    return approvalsChain;
  });
  approvalsChain.not = vi.fn(() => approvalsChain);
  approvalsChain.order = vi.fn(() => approvalsChain);
  approvalsChain.limit = vi.fn(() => Promise.resolve({ data: approvals, error: null }));

  const paymentsChain: Record<string, ReturnType<typeof vi.fn>> = {};
  paymentsChain.select = vi.fn(() => paymentsChain);
  paymentsChain.eq = vi.fn(() => paymentsChain);
  paymentsChain.order = vi.fn(() => paymentsChain);
  paymentsChain.limit = vi.fn(() => Promise.resolve({ data: payments, error: null }));

  // attendee count query: select().eq("year").eq("attendance_response") → Promise  (no .not)
  const attendeeChain: Record<string, ReturnType<typeof vi.fn>> = {};
  attendeeChain.select = vi.fn(() => attendeeChain);
  attendeeChain.eq = vi.fn((field: string) => {
    if (field === "attendance_response") return Promise.resolve({ count: attendeeCount, error: null });
    return attendeeChain;
  });

  // unpaid attendee query: select().eq("year").eq("attendance_response").not() → Promise
  const unpaidChain: Record<string, ReturnType<typeof vi.fn>> = {};
  unpaidChain.select = vi.fn(() => unpaidChain);
  unpaidChain.eq = vi.fn(() => unpaidChain); // both eq calls return chain
  unpaidChain.not = vi.fn(() => Promise.resolve({ count: unpaidAttendeeCount, error: null }));

  let duesStatusCallCount = 0;

  const memberCampYearsChain: Record<string, ReturnType<typeof vi.fn>> = {};
  memberCampYearsChain.select = vi.fn(() => memberCampYearsChain);
  memberCampYearsChain.eq = vi.fn(() => memberCampYearsChain);
  memberCampYearsChain.in = vi.fn(() => Promise.resolve({ count: higherTierCount, error: null }));

  return {
    from: vi.fn((table: string) => {
      if (table === "applications") return approvalsChain;
      if (table === "payments") return paymentsChain;
      if (table === "member_dues_status") {
        duesStatusCallCount += 1;
        return duesStatusCallCount === 1 ? attendeeChain : unpaidChain;
      }
      if (table === "member_camp_years") return memberCampYearsChain;
      throw new Error(`unexpected table: ${table}`);
    }),
  } as unknown as Client;
}

describe("fetchAdminCelebrations", () => {
  it("filters payments by dues year in the query", async () => {
    const paymentsEqSpy = vi.fn();
    const paymentsChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      order: ReturnType<typeof vi.fn>;
      limit: ReturnType<typeof vi.fn>;
    };
    paymentsChain.select = vi.fn(() => paymentsChain);
    paymentsChain.eq = paymentsEqSpy.mockImplementation(() => paymentsChain);
    paymentsChain.order = vi.fn(() => paymentsChain);
    paymentsChain.limit = vi.fn(() => Promise.resolve({ data: [], error: null }));

    let applicationsSelectHead = false;
    const applicationsChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      not: ReturnType<typeof vi.fn>;
      order: ReturnType<typeof vi.fn>;
      limit: ReturnType<typeof vi.fn>;
    };
    applicationsChain.select = vi.fn((_: string, options?: { count?: string; head?: boolean }) => {
      applicationsSelectHead = Boolean(options?.head);
      return applicationsChain;
    });
    applicationsChain.eq = vi.fn().mockImplementation((field: string) => {
      if (applicationsSelectHead && field === "year") {
        applicationsSelectHead = false;
        return Promise.resolve({ count: 120, error: null });
      }
      return applicationsChain;
    });
    applicationsChain.not = vi.fn().mockImplementation(() => applicationsChain);
    applicationsChain.order = vi.fn(() => applicationsChain);
    applicationsChain.limit = vi.fn(() => Promise.resolve({ data: [], error: null }));

    const attendeeDuesStatusChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
    };
    attendeeDuesStatusChain.select = vi.fn(() => attendeeDuesStatusChain);
    attendeeDuesStatusChain.eq = vi.fn((field: string) => {
      if (field === "attendance_response") {
        return Promise.resolve({ count: 40, error: null });
      }
      return attendeeDuesStatusChain;
    });

    const unpaidDuesStatusChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      not: ReturnType<typeof vi.fn>;
    };
    unpaidDuesStatusChain.select = vi.fn(() => unpaidDuesStatusChain);
    unpaidDuesStatusChain.eq = vi.fn((field: string) => {
      if (field === "attendance_response") {
        return unpaidDuesStatusChain;
      }
      return unpaidDuesStatusChain;
    });
    unpaidDuesStatusChain.not = vi.fn((field: string) => {
      if (field === "has_paid_base_dues") {
        return Promise.resolve({ count: 0, error: null });
      }
      return unpaidDuesStatusChain;
    });

    const memberCampYearsChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      in: ReturnType<typeof vi.fn>;
    };
    memberCampYearsChain.select = vi.fn(() => memberCampYearsChain);
    memberCampYearsChain.eq = vi.fn(() => memberCampYearsChain);
    memberCampYearsChain.in = vi.fn(() => Promise.resolve({ count: 12, error: null }));

    let duesStatusFromCallCount = 0;
    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === "applications") {
          return applicationsChain;
        }
        if (table === "payments") {
          return paymentsChain;
        }
        if (table === "member_dues_status") {
          duesStatusFromCallCount += 1;
          return duesStatusFromCallCount === 1 ? attendeeDuesStatusChain : unpaidDuesStatusChain;
        }
        if (table === "member_camp_years") {
          return memberCampYearsChain;
        }
        throw new Error(`unexpected table ${table}`);
      }),
    } as unknown as Client;

    await fetchAdminCelebrations(mockSupabase, 2026);

    expect(paymentsEqSpy).toHaveBeenCalledWith("dues_payments.year", 2026);
    expect(attendeeDuesStatusChain.eq).toHaveBeenCalledWith("year", 2026);
    expect(unpaidDuesStatusChain.eq).toHaveBeenCalledWith("year", 2026);
    expect(memberCampYearsChain.eq).toHaveBeenCalledWith("year", 2026);
    expect(memberCampYearsChain.in).toHaveBeenCalledWith("profile.selected_dues_tier", [
      "standard",
      "supporter",
      "patron",
    ]);
  });

  it("includes milestone celebrations when thresholds are met", async () => {
    const paymentsChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      order: ReturnType<typeof vi.fn>;
      limit: ReturnType<typeof vi.fn>;
    };
    paymentsChain.select = vi.fn(() => paymentsChain);
    paymentsChain.eq = vi.fn(() => paymentsChain);
    paymentsChain.order = vi.fn(() => paymentsChain);
    paymentsChain.limit = vi.fn(() => Promise.resolve({ data: [], error: null }));

    let applicationsSelectHead = false;
    const applicationsChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      not: ReturnType<typeof vi.fn>;
      order: ReturnType<typeof vi.fn>;
      limit: ReturnType<typeof vi.fn>;
    };
    applicationsChain.select = vi.fn((_: string, options?: { count?: string; head?: boolean }) => {
      applicationsSelectHead = Boolean(options?.head);
      return applicationsChain;
    });
    applicationsChain.eq = vi.fn((field: string) => {
      if (applicationsSelectHead && field === "year") {
        applicationsSelectHead = false;
        return Promise.resolve({ count: 101, error: null });
      }
      return applicationsChain;
    });
    applicationsChain.not = vi.fn(() => applicationsChain);
    applicationsChain.order = vi.fn(() => applicationsChain);
    applicationsChain.limit = vi.fn(() => Promise.resolve({ data: [], error: null }));

    const attendeeDuesStatusChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
    };
    attendeeDuesStatusChain.select = vi.fn(() => attendeeDuesStatusChain);
    attendeeDuesStatusChain.eq = vi.fn((field: string) => {
      if (field === "attendance_response") {
        return Promise.resolve({ count: 42, error: null });
      }
      return attendeeDuesStatusChain;
    });

    const unpaidDuesStatusChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      not: ReturnType<typeof vi.fn>;
    };
    unpaidDuesStatusChain.select = vi.fn(() => unpaidDuesStatusChain);
    unpaidDuesStatusChain.eq = vi.fn((field: string) => {
      if (field === "attendance_response") {
        return unpaidDuesStatusChain;
      }
      return unpaidDuesStatusChain;
    });
    unpaidDuesStatusChain.not = vi.fn((field: string) => {
      if (field === "has_paid_base_dues") {
        return Promise.resolve({ count: 0, error: null });
      }
      return unpaidDuesStatusChain;
    });

    const memberCampYearsChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      in: ReturnType<typeof vi.fn>;
    };
    memberCampYearsChain.select = vi.fn(() => memberCampYearsChain);
    memberCampYearsChain.eq = vi.fn(() => memberCampYearsChain);
    memberCampYearsChain.in = vi.fn(() => Promise.resolve({ count: 7, error: null }));

    let duesStatusFromCallCount = 0;
    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === "applications") {
          return applicationsChain;
        }
        if (table === "payments") {
          return paymentsChain;
        }
        if (table === "member_dues_status") {
          duesStatusFromCallCount += 1;
          return duesStatusFromCallCount === 1 ? attendeeDuesStatusChain : unpaidDuesStatusChain;
        }
        if (table === "member_camp_years") {
          return memberCampYearsChain;
        }
        throw new Error(`unexpected table ${table}`);
      }),
    } as unknown as Client;

    const items = await fetchAdminCelebrations(mockSupabase, 2026, 10);

    expect(items.some((item) => item.id === "milestone-approved-2026")).toBe(true);
    expect(items.some((item) => item.id === "milestone-dues-2026")).toBe(true);
    expect(items.some((item) => item.id === "milestone-higher-tier-2026")).toBe(true);
  });

  it("includes approval and payment celebration items with formatted output", async () => {
    let applicationsSelectHead = false;
    const applicationsChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      not: ReturnType<typeof vi.fn>;
      order: ReturnType<typeof vi.fn>;
      limit: ReturnType<typeof vi.fn>;
    };
    applicationsChain.select = vi.fn((_: string, options?: { head?: boolean }) => {
      applicationsSelectHead = Boolean(options?.head);
      return applicationsChain;
    });
    applicationsChain.eq = vi.fn((field: string) => {
      if (applicationsSelectHead && field === "year") {
        applicationsSelectHead = false;
        return Promise.resolve({ count: 10, error: null });
      }
      return applicationsChain;
    });
    applicationsChain.not = vi.fn(() => applicationsChain);
    applicationsChain.order = vi.fn(() => applicationsChain);
    applicationsChain.limit = vi.fn(() =>
      Promise.resolve({
        data: [
          {
            id: "app-1",
            decision_made_at: "2026-05-02T10:00:00.000Z",
            profile: { name: "Alex" },
          },
        ],
        error: null,
      }),
    );

    const paymentsChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      order: ReturnType<typeof vi.fn>;
      limit: ReturnType<typeof vi.fn>;
    };
    paymentsChain.select = vi.fn(() => paymentsChain);
    paymentsChain.eq = vi.fn(() => paymentsChain);
    paymentsChain.order = vi.fn(() => paymentsChain);
    paymentsChain.limit = vi.fn(() =>
      Promise.resolve({
        data: [
          {
            id: "pay-1",
            amount: 123.45,
            created_at: "2026-05-03T10:00:00.000Z",
            profile: { name: "Sam" },
          },
        ],
        error: null,
      }),
    );

    let duesStatusFromCallCount = 0;
    const attendeeDuesStatusChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
    };
    attendeeDuesStatusChain.select = vi.fn(() => attendeeDuesStatusChain);
    attendeeDuesStatusChain.eq = vi.fn((field: string) => {
      if (field === "attendance_response") {
        return Promise.resolve({ count: 1, error: null });
      }
      return attendeeDuesStatusChain;
    });

    const unpaidDuesStatusChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      not: ReturnType<typeof vi.fn>;
    };
    unpaidDuesStatusChain.select = vi.fn(() => unpaidDuesStatusChain);
    unpaidDuesStatusChain.eq = vi.fn((field: string) => {
      if (field === "attendance_response") {
        return unpaidDuesStatusChain;
      }
      return unpaidDuesStatusChain;
    });
    unpaidDuesStatusChain.not = vi.fn(() => Promise.resolve({ count: 1, error: null }));

    const memberCampYearsChain = {} as {
      select: ReturnType<typeof vi.fn>;
      eq: ReturnType<typeof vi.fn>;
      in: ReturnType<typeof vi.fn>;
    };
    memberCampYearsChain.select = vi.fn(() => memberCampYearsChain);
    memberCampYearsChain.eq = vi.fn(() => memberCampYearsChain);
    memberCampYearsChain.in = vi.fn(() => Promise.resolve({ count: 0, error: null }));

    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === "applications") {
          return applicationsChain;
        }
        if (table === "payments") {
          return paymentsChain;
        }
        if (table === "member_dues_status") {
          duesStatusFromCallCount += 1;
          return duesStatusFromCallCount === 1 ? attendeeDuesStatusChain : unpaidDuesStatusChain;
        }
        if (table === "member_camp_years") {
          return memberCampYearsChain;
        }
        throw new Error(`unexpected table ${table}`);
      }),
    } as unknown as Client;

    const items = await fetchAdminCelebrations(mockSupabase, 2026, 10);

    expect(items.some((item) => item.id === "approval-app-1" && item.title.includes("Alex"))).toBe(true);
    expect(items.some((item) => item.id === "payment-pay-1" && item.subtitle === "$123.45")).toBe(true);
  });
});

describe("shouldKeepActivityRow", () => {
  it("keeps non-status_changed rows", () => {
    expect(shouldKeepActivityRow({ action: "approved", details: {} })).toBe(true);
    expect(shouldKeepActivityRow({ action: "application_started", details: {} })).toBe(true);
  });

  it("keeps status_changed rows whose new_status is pending", () => {
    expect(shouldKeepActivityRow({ action: "status_changed", details: { new_status: "pending" } })).toBe(true);
  });

  it("drops status_changed rows whose new_status has an explicit partner row", () => {
    for (const newStatus of [
      "invite_sent",
      "interview_scheduled",
      "interviewed",
      "approved",
      "waitlisted",
      "rejected",
    ]) {
      expect(shouldKeepActivityRow({ action: "status_changed", details: { new_status: newStatus } })).toBe(false);
    }
  });

  it("keeps status_changed rows with unexpected new_status (safety valve)", () => {
    expect(shouldKeepActivityRow({ action: "status_changed", details: { new_status: "totally_new_state" } })).toBe(
      true,
    );
  });

  it("keeps status_changed rows with malformed details", () => {
    expect(shouldKeepActivityRow({ action: "status_changed", details: null })).toBe(true);
    expect(shouldKeepActivityRow({ action: "status_changed", details: "not an object" })).toBe(true);
  });
});

describe("buildActivitySubtitle", () => {
  it("returns applicant name alone when actor is null", () => {
    expect(buildActivitySubtitle("Alice", null, false)).toBe("Alice");
  });

  it("returns applicant name alone for applicant-initiated actions even when actor exists", () => {
    expect(buildActivitySubtitle("Alice", "Alice", true)).toBe("Alice");
  });

  it("appends actor with bullet separator when actor differs and action is admin-initiated", () => {
    expect(buildActivitySubtitle("Alice", "Bob", false)).toBe("Alice · Bob");
  });
});

// ---------------------------------------------------------------------------
// integration test for suppression behavior in fetchAdminActivityFeed
// ---------------------------------------------------------------------------

type SuppressionStubRow = {
  id: string;
  action: string;
  details: Record<string, unknown>;
  actor_user_id: string | null;
  created_at: string;
  application: { id: string; profile: { name: string | null } | null };
};

function makeSuppressionStubClient(rows: SuppressionStubRow[], profilesById: Record<string, string> = {}) {
  return {
    from(table: string) {
      if (table === "application_audit_logs") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: () => Promise.resolve({ data: rows, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            in: (_col: string, ids: string[]) =>
              Promise.resolve({
                data: ids.filter((id) => profilesById[id] !== undefined).map((id) => ({ id, name: profilesById[id] })),
                error: null,
              }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
}

describe("fetchAdminActivityFeed (integration: suppression)", () => {
  it("drops suppressed status_changed rows and keeps the explicit partner", async () => {
    const rows: SuppressionStubRow[] = [
      {
        id: "1",
        action: "status_changed",
        details: { old_status: "interviewed", new_status: "approved" },
        actor_user_id: null,
        created_at: "2026-06-14T12:00:00Z",
        application: { id: "app1", profile: { name: "Alice" } },
      },
      {
        id: "2",
        action: "approved",
        details: {},
        actor_user_id: null,
        created_at: "2026-06-14T12:00:01Z",
        application: { id: "app1", profile: { name: "Alice" } },
      },
      {
        id: "3",
        action: "status_changed",
        details: { old_status: "draft", new_status: "pending" },
        actor_user_id: null,
        created_at: "2026-06-14T11:00:00Z",
        application: { id: "app2", profile: { name: "Bob" } },
      },
    ];

    // biome-ignore lint/suspicious/noExplicitAny: stub client shape simpler than full type
    const result = await fetchAdminActivityFeed(makeSuppressionStubClient(rows) as any, 2026);

    const summaries = result.map((r) => r.summary);
    expect(summaries).toContain("Approved");
    expect(summaries).toContain("Application submitted");
    expect(summaries).not.toContain("Alice: interviewed → approved");
  });

  it("resolves interviewer names via profiles.id (the admin profile id stored by assignInterviewer)", async () => {
    const interviewerProfileId = "00000000-0000-0000-0000-0000000000aa";
    const rows: SuppressionStubRow[] = [
      {
        id: "10",
        action: "interviewer_assigned",
        details: { interviewer_id: interviewerProfileId },
        actor_user_id: null,
        created_at: "2026-06-14T12:00:00Z",
        application: { id: "app3", profile: { name: "Alice" } },
      },
    ];

    const result = await fetchAdminActivityFeed(
      // biome-ignore lint/suspicious/noExplicitAny: stub client shape simpler than full type
      makeSuppressionStubClient(rows, { [interviewerProfileId]: "Cara" }) as any,
      2026,
    );

    expect(result[0].summary).toBe("Interviewer assigned: Cara");
  });
});
