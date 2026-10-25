import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ── Mocks ──────────────────────────────────────────────────────────────

const mockSendEmail = vi.fn();
const mockFetchAllMemberReadiness = vi.fn();
vi.mock("./client", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("./templates/payment-reminder", () => ({
  PaymentReminderEmail: (props: unknown) => props,
}));
vi.mock("./templates/document-reminder", () => ({
  DocumentReminderEmail: (props: unknown) => props,
}));
vi.mock("./templates/onboarding-reminder", () => ({
  OnboardingReminderEmail: (props: unknown) => props,
}));
vi.mock("./templates/generic-reminder", () => ({
  GenericReminderEmail: (props: unknown) => props,
}));
vi.mock("@/lib/gates/bulk", () => ({
  fetchAllMemberReadiness: (...args: unknown[]) => mockFetchAllMemberReadiness(...args),
}));

vi.mock("@/lib/storyblok/email-content", () => ({
  getEmailSendProps: vi.fn((_templateId: string, _vars: Record<string, string>, opts?: { defaultSubject?: string }) =>
    Promise.resolve({
      subject: opts?.defaultSubject ?? "Subject",
      baseContent: null,
      templateContent: null,
    }),
  ),
}));

const mockSendPush = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/notifications/push", () => ({
  sendPush: (...args: unknown[]) => mockSendPush(...args),
  // biome-ignore lint/suspicious/noEmptyBlockStatements: test no-op stub
  pushNoop: () => {},
}));

// Supabase mock — builds a chainable query builder for each test
const mockQueryResult = vi.fn();
const mockInsert = vi.fn();
const mockSingle = vi.fn();

function createChainableMock() {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};
  // Every method returns the same chain, with the terminal calls returning results
  for (const method of ["select", "eq", "in", "gte", "not", "is", "single", "limit"]) {
    chain[method] = vi.fn(() => chain);
  }
  chain.single.mockImplementation(() => mockSingle());
  // Make the chain thenable so `await supabase.from(...).select(...).in(...)` resolves
  // biome-ignore lint/suspicious/noThenProperty: mock Supabase thenable chain
  (chain as Record<string, unknown>).then = (resolve: (v: unknown) => void) =>
    Promise.resolve(mockQueryResult()).then(resolve);
  return chain;
}

function buildSupabaseClient() {
  const chain = createChainableMock();
  return {
    from: vi.fn((table: string) => {
      if (table === "document_reminders") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              eq: vi.fn(() => ({
                eq: vi.fn(() => ({
                  single: mockSingle,
                  maybeSingle: mockSingle,
                })),
              })),
            })),
          })),
          insert: mockInsert,
        };
      }
      return chain;
    }),
  };
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() => Promise.resolve(buildSupabaseClient())),
  createServiceClient: vi.fn(() => buildSupabaseClient()),
}));

import {
  sendAttendanceNudgeReminders,
  sendDocumentReminders,
  sendLogisticsUndecidedReminders,
  sendOnboardingReminders,
  sendPaymentReminders,
  sendPhotoAvatarReminders,
  sendPhotoFullsizeReminders,
} from "./send-reminders";

// These fixtures use local calendar offsets, so keep their elapsed-day thresholds
// independent of the wall clock and DST transitions. Only Date is faked; async
// work retains real timers.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-07-01T12:00:00.000Z"));
  // clearAllMocks does not discard unconsumed mockResolvedValueOnce entries.
  mockQueryResult.mockReset().mockResolvedValue({ data: [] });
  mockSingle.mockReset().mockResolvedValue({ data: null });
  mockInsert.mockReset().mockResolvedValue({ error: null });
  mockSendEmail.mockReset().mockResolvedValue({ success: true });
  mockFetchAllMemberReadiness.mockReset().mockResolvedValue([]);
  mockSendPush.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

// ── sendPaymentReminders ───────────────────────────────────────────────

describe("sendPaymentReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendEmail.mockResolvedValue({ success: true });
  });

  it("returns { sent: 0 } when no unpaid profiles exist", async () => {
    mockQueryResult.mockResolvedValue({ data: [] });

    const result = await sendPaymentReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("returns { sent: 0 } when data is null", async () => {
    mockQueryResult.mockResolvedValue({ data: null });

    const result = await sendPaymentReminders();

    expect(result).toEqual({ sent: 0 });
  });

  it("sends reminders to profiles with outstanding balances", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        { user_id: "u1", name: "Alice Smith", email: "alice@test.com", amount_owed: 200, amount_paid: 50 },
        { user_id: "u2", name: "Bob Jones", email: "bob@test.com", amount_owed: 100, amount_paid: 0 },
      ],
    });

    const result = await sendPaymentReminders();

    expect(result).toEqual({ sent: 2 });
    expect(mockSendEmail).toHaveBeenCalledTimes(2);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alice@test.com",
        subject: "Payment Reminder: $150.00 due",
        emailType: "payment_reminder",
        memberId: "u1",
      }),
    );
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "bob@test.com",
        subject: "Payment Reminder: $100.00 due",
        memberId: "u2",
      }),
    );
  });

  it("skips profiles with missing email, name, or user_id", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        { user_id: "u1", name: null, email: "a@b.com", amount_owed: 100, amount_paid: 0 },
        { user_id: null, name: "Test", email: "b@c.com", amount_owed: 100, amount_paid: 0 },
        { user_id: "u3", name: "Valid", email: null, amount_owed: 100, amount_paid: 0 },
      ],
    });

    const result = await sendPaymentReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("skips profiles with zero or negative balance", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        { user_id: "u1", name: "Paid Up", email: "paid@test.com", amount_owed: 100, amount_paid: 100 },
        { user_id: "u2", name: "Overpaid", email: "over@test.com", amount_owed: 50, amount_paid: 75 },
      ],
    });

    const result = await sendPaymentReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("counts only successful sends", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        { user_id: "u1", name: "Alice", email: "a@b.com", amount_owed: 100, amount_paid: 0 },
        { user_id: "u2", name: "Bob", email: "b@c.com", amount_owed: 100, amount_paid: 0 },
      ],
    });
    mockSendEmail.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false });

    const result = await sendPaymentReminders();

    expect(result).toEqual({ sent: 1 });
  });

  it("throws when profiles query returns an error (line 25 true branch)", async () => {
    mockQueryResult.mockResolvedValue({ data: null, error: { message: "payment status fetch failed" } });

    await expect(sendPaymentReminders()).rejects.toMatchObject({ message: "payment status fetch failed" });
  });

  it("treats null amount_owed and amount_paid as 0 (line 34 || 0 branch)", async () => {
    mockQueryResult.mockResolvedValue({
      data: [{ user_id: "u1", name: "Alice", email: "a@b.com", amount_owed: null, amount_paid: null }],
    });

    // balance = (null || 0) - (null || 0) = 0, which is <= 0, so profile is skipped
    const result = await sendPaymentReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

// ── sendOnboardingReminders ────────────────────────────────────────────

describe("sendOnboardingReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendEmail.mockResolvedValue({ success: true });
    mockFetchAllMemberReadiness.mockResolvedValue([]);
  });

  it("returns { sent: 0 } when no members are incomplete", async () => {
    mockFetchAllMemberReadiness.mockResolvedValue([
      {
        id: "m1",
        email: "done@test.com",
        name: "Done Member",
        readinessPercent: 100,
        gateResults: {
          active: { requirements: [] },
          profile: { requirements: [] },
          shift: { requirements: [] },
          shelter: { requirements: [] },
          admin: { requirements: [] },
        },
      },
    ]);

    const result = await sendOnboardingReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it("skips incomplete members with missing email", async () => {
    mockFetchAllMemberReadiness.mockResolvedValue([
      {
        id: "m1",
        email: null,
        name: "No Email",
        readinessPercent: 75,
        gateResults: {
          active: {
            requirements: [
              { status: "incomplete", label: "Activate account", actionUrl: "/activate", actionLabel: "Activate" },
            ],
          },
          profile: { requirements: [] },
          shift: { requirements: [] },
          shelter: { requirements: [] },
          admin: { requirements: [] },
        },
      },
    ]);

    const result = await sendOnboardingReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("sends reminders with pending items and increments only successful sends", async () => {
    mockFetchAllMemberReadiness.mockResolvedValue([
      {
        id: "m1",
        email: "one@test.com",
        name: "Taylor One",
        readinessPercent: 20,
        gateResults: {
          active: {
            requirements: [
              { status: "incomplete", label: "Verify account", actionUrl: "/member/verify", actionLabel: "Verify" },
              { status: "complete", label: "Already done" },
            ],
          },
          profile: {
            requirements: [
              {
                status: "incomplete",
                label: "Complete profile",
                actionUrl: "/member/profile",
                actionLabel: "Complete",
              },
            ],
          },
          shift: { requirements: [] },
          shelter: { requirements: [] },
          admin: { requirements: [] },
        },
      },
      {
        id: "m2",
        email: "two@test.com",
        name: null,
        readinessPercent: 10,
        gateResults: {
          active: {
            requirements: [
              { status: "incomplete", label: "Activate account", actionUrl: "/member/active", actionLabel: "Activate" },
            ],
          },
          profile: { requirements: [] },
          shift: { requirements: [] },
          shelter: { requirements: [] },
          admin: { requirements: [] },
        },
      },
    ]);
    mockSendEmail.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false });

    const result = await sendOnboardingReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendEmail).toHaveBeenCalledTimes(2);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "one@test.com",
        emailType: "onboarding_reminder",
        memberId: "m1",
      }),
    );
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "two@test.com",
        emailType: "onboarding_reminder",
        memberId: "m2",
      }),
    );
    expect(mockSendPush).toHaveBeenCalledTimes(1);
    expect(mockSendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["m1"],
        category: "onboarding_reminder",
        body: "You have 2 items left to complete",
      }),
    );
  });

  it("skips members with no actionable pending requirements", async () => {
    mockFetchAllMemberReadiness.mockResolvedValue([
      {
        id: "m1",
        email: "completeish@test.com",
        name: "No Pending",
        readinessPercent: 0,
        gateResults: {
          active: { requirements: [{ status: "complete", label: "Already complete" }] },
          profile: { requirements: [] },
          shift: { requirements: [] },
          shelter: { requirements: [] },
          admin: { requirements: [] },
        },
      },
    ]);

    const result = await sendOnboardingReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

// ── sendDocumentReminders ──────────────────────────────────────────────

describe("sendDocumentReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendEmail.mockResolvedValue({ success: true });
    mockInsert.mockResolvedValue({ error: null });
  });

  it("returns { sent: 0 } when no documents with deadlines", async () => {
    mockQueryResult.mockResolvedValue({ data: [] });

    const result = await sendDocumentReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("returns { sent: 0 } when data is null", async () => {
    mockQueryResult.mockResolvedValue({ data: null });

    const result = await sendDocumentReminders();

    expect(result).toEqual({ sent: 0 });
  });

  it("returns { sent: 0 } when deadline is not a reminder threshold day", async () => {
    // 5 days out — not a threshold (only 1, 3, 7, and overdue trigger sends)
    const fiveDaysOut = new Date();
    fiveDaysOut.setDate(fiveDaysOut.getDate() + 5);

    mockQueryResult
      .mockResolvedValueOnce({
        data: [{ id: "doc1", name: "Waiver", deadline: fiveDaysOut.toISOString() }],
      })
      // Second call for unsigned profiles — should not happen since reminderType will be null
      .mockResolvedValue({ data: [] });

    const result = await sendDocumentReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("sends reminders for documents due in 7 days", async () => {
    const sevenDaysOut = new Date();
    sevenDaysOut.setDate(sevenDaysOut.getDate() + 7);

    // First query: documents
    mockQueryResult
      .mockResolvedValueOnce({
        data: [{ id: "doc1", name: "Liability Waiver", deadline: sevenDaysOut.toISOString() }],
      })
      // Second query: unsigned profiles
      .mockResolvedValueOnce({
        data: [{ id: "p1", name: "Alice Smith", email: "alice@test.com", document_signatures: [] }],
      });

    // No existing reminder
    mockSingle.mockResolvedValue({ data: null });

    const result = await sendDocumentReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alice@test.com",
        subject: "Action Required: Sign Liability Waiver",
        emailType: "document_reminder",
        memberId: "p1",
      }),
    );
    expect(mockInsert).toHaveBeenCalledWith({
      document_id: "doc1",
      user_id: "p1",
      reminder_type: "7day",
    });
  });

  it("skips profiles who already signed the document", async () => {
    const threeDaysOut = new Date();
    threeDaysOut.setDate(threeDaysOut.getDate() + 3);

    mockQueryResult
      .mockResolvedValueOnce({
        data: [{ id: "doc1", name: "Waiver", deadline: threeDaysOut.toISOString() }],
      })
      .mockResolvedValueOnce({
        data: [
          // This profile already signed doc1
          { id: "p1", name: "Alice", email: "alice@test.com", document_signatures: [{ document_id: "doc1" }] },
          // This profile hasn't signed
          { id: "p2", name: "Bob", email: "bob@test.com", document_signatures: [] },
        ],
      });

    mockSingle.mockResolvedValue({ data: null }); // No existing reminder for Bob

    const result = await sendDocumentReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "bob@test.com" }));
  });

  it("skips profiles who were already reminded for this threshold", async () => {
    const oneDayOut = new Date();
    oneDayOut.setDate(oneDayOut.getDate() + 1);

    mockQueryResult
      .mockResolvedValueOnce({
        data: [{ id: "doc1", name: "Waiver", deadline: oneDayOut.toISOString() }],
      })
      .mockResolvedValueOnce({
        data: [{ id: "p1", name: "Alice", email: "alice@test.com", document_signatures: [] }],
      });

    // Existing reminder found — already sent this type
    mockSingle.mockResolvedValue({ data: { id: "reminder-1" } });

    const result = await sendDocumentReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("skips profiles with missing email or name", async () => {
    const sevenDaysOut = new Date();
    sevenDaysOut.setDate(sevenDaysOut.getDate() + 7);

    mockQueryResult
      .mockResolvedValueOnce({
        data: [{ id: "doc1", name: "Waiver", deadline: sevenDaysOut.toISOString() }],
      })
      .mockResolvedValueOnce({
        data: [
          { id: "p1", name: null, email: "a@b.com", document_signatures: [] },
          { id: "p2", name: "Test", email: null, document_signatures: [] },
        ],
      });

    const result = await sendDocumentReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("sends overdue reminders for past-deadline documents", async () => {
    // Use 3 days ago instead of 1 to avoid DST edge cases where setDate(-1) produces
    // only 23 hours ago (Math.ceil(-0.958) = 0, not < 0, so overdue isn't triggered)
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 3);

    mockQueryResult
      .mockResolvedValueOnce({
        data: [{ id: "doc1", name: "Code of Conduct", deadline: yesterday.toISOString() }],
      })
      .mockResolvedValueOnce({
        data: [{ id: "p1", name: "Alice", email: "alice@test.com", document_signatures: [] }],
      });

    mockSingle.mockResolvedValue({ data: null });

    const result = await sendDocumentReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockInsert).toHaveBeenCalledWith(expect.objectContaining({ reminder_type: "overdue" }));
  });

  it("logs error but still counts sent when document_reminders insert fails", async () => {
    const sevenDaysOut = new Date();
    sevenDaysOut.setDate(sevenDaysOut.getDate() + 7);

    mockQueryResult
      .mockResolvedValueOnce({
        data: [{ id: "doc1", name: "Waiver", deadline: sevenDaysOut.toISOString() }],
      })
      .mockResolvedValueOnce({
        data: [{ id: "p1", name: "Alice", email: "alice@test.com", document_signatures: [] }],
      });

    mockSingle.mockResolvedValue({ data: null });
    mockInsert.mockResolvedValue({ error: { message: "DB write failed" } });

    const result = await sendDocumentReminders();

    // Email was sent successfully, so sent count is 1 even though insert failed
    expect(result).toEqual({ sent: 1 });
  });

  it("throws when profiles query returns an error", async () => {
    const sevenDaysOut = new Date();
    sevenDaysOut.setDate(sevenDaysOut.getDate() + 7);

    mockQueryResult
      .mockResolvedValueOnce({
        data: [{ id: "doc1", name: "Waiver", deadline: sevenDaysOut.toISOString() }],
      })
      .mockResolvedValueOnce({ data: null, error: { message: "profiles fetch failed" } });

    await expect(sendDocumentReminders()).rejects.toMatchObject({ message: "profiles fetch failed" });
  });

  it("throws when dedup maybeSingle returns an error", async () => {
    const sevenDaysOut = new Date();
    sevenDaysOut.setDate(sevenDaysOut.getDate() + 7);

    mockQueryResult
      .mockResolvedValueOnce({
        data: [{ id: "doc1", name: "Waiver", deadline: sevenDaysOut.toISOString() }],
      })
      .mockResolvedValueOnce({
        data: [{ id: "p1", name: "Alice", email: "alice@test.com", document_signatures: [] }],
      });

    mockSingle.mockResolvedValue({ data: null, error: { message: "dedup check failed" } });

    await expect(sendDocumentReminders()).rejects.toMatchObject({ message: "dedup check failed" });
  });

  it("does not increment sent count when email send fails", async () => {
    const sevenDaysOut = new Date();
    sevenDaysOut.setDate(sevenDaysOut.getDate() + 7);

    mockQueryResult
      .mockResolvedValueOnce({
        data: [{ id: "doc1", name: "Waiver", deadline: sevenDaysOut.toISOString() }],
      })
      .mockResolvedValueOnce({
        data: [{ id: "p1", name: "Alice", email: "alice@test.com", document_signatures: [] }],
      });

    mockSingle.mockResolvedValue({ data: null });
    mockSendEmail.mockResolvedValue({ success: false });

    const result = await sendDocumentReminders();

    expect(result).toEqual({ sent: 0 });
  });

  it("throws when documents query returns an error (line 211 true branch)", async () => {
    // The chainable mock's `then` resolves with { data: null, error: ... } to simulate a DB error
    mockQueryResult.mockResolvedValueOnce({ data: null, error: { message: "documents fetch failed" } });

    await expect(sendDocumentReminders()).rejects.toMatchObject({ message: "documents fetch failed" });
  });

  it("skips documents with null deadline despite query filter (line 217 true branch)", async () => {
    // Defensive: if a row somehow has null deadline after the DB filter, it is skipped
    mockQueryResult
      .mockResolvedValueOnce({
        data: [{ id: "doc1", name: "Waiver", deadline: null }],
      })
      // Second query for profiles should NOT be reached since deadline is null → skip
      .mockResolvedValue({ data: [] });

    const result = await sendDocumentReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("treats null document_signatures as empty array (line 246 inner || [] branch)", async () => {
    const sevenDaysOut = new Date();
    sevenDaysOut.setDate(sevenDaysOut.getDate() + 7);

    mockQueryResult
      .mockResolvedValueOnce({
        data: [{ id: "doc1", name: "Waiver", deadline: sevenDaysOut.toISOString() }],
      })
      // profile has null document_signatures → treated as [] → not signed → send reminder
      .mockResolvedValueOnce({
        data: [{ id: "p1", name: "Alice", email: "alice@test.com", document_signatures: null }],
      });

    mockSingle.mockResolvedValue({ data: null });

    const result = await sendDocumentReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "alice@test.com" }));
  });

  it("handles null unsignedProfiles by treating it as empty array (lines 245-246 || [] branch)", async () => {
    const sevenDaysOut = new Date();
    sevenDaysOut.setDate(sevenDaysOut.getDate() + 7);

    mockQueryResult
      .mockResolvedValueOnce({
        data: [{ id: "doc1", name: "Waiver", deadline: sevenDaysOut.toISOString() }],
      })
      // profiles query returns null data (but no error) → treated as []
      .mockResolvedValueOnce({ data: null });

    const result = await sendDocumentReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

// ── sendOnboardingReminders ────────────────────────────────────────────

const COMPLETE_GATE = {
  requirements: [{ status: "complete", label: "Done", actionUrl: "/", actionLabel: "Go" }],
};
const INCOMPLETE_GATE = {
  requirements: [
    { status: "complete", label: "Done", actionUrl: "/", actionLabel: "Go" },
    { status: "incomplete", label: "Assign a Shift", actionUrl: "/member/shifts", actionLabel: "Sign Up" },
  ],
};

function buildMember(overrides: Partial<{ id: string; email: string; readinessPercent: number }> = {}) {
  return {
    id: overrides.id ?? "m1",
    name: "Alice Smith",
    email: overrides.email ?? "alice@test.com",
    role: "member",
    status: "active",
    readinessPercent: overrides.readinessPercent ?? 75,
    gateResults: {
      active: COMPLETE_GATE,
      profile: COMPLETE_GATE,
      shift: INCOMPLETE_GATE,
      shelter: COMPLETE_GATE,
      admin: COMPLETE_GATE,
    },
    onboarding: { whatsappJoined: false, meownualAcknowledged: false, bikeRentalInterest: null },
    outstandingItems: ["Assign a shift"],
  };
}

describe("sendOnboardingReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendEmail.mockResolvedValue({ success: true });
    mockFetchAllMemberReadiness.mockResolvedValue([]);
  });

  it("returns { sent: 0 } when all members have 100% readiness", async () => {
    mockFetchAllMemberReadiness.mockResolvedValue([{ ...buildMember(), readinessPercent: 100 }]);

    const result = await sendOnboardingReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("returns { sent: 0 } when fetchAllMemberReadiness returns empty list", async () => {
    const result = await sendOnboardingReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("skips members with no email", async () => {
    mockFetchAllMemberReadiness.mockResolvedValue([buildMember({ email: "" })]);

    const result = await sendOnboardingReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("skips members whose incomplete gates have no pending requirements", async () => {
    const memberAllComplete = buildMember();
    memberAllComplete.gateResults.shift = COMPLETE_GATE;

    mockFetchAllMemberReadiness.mockResolvedValue([memberAllComplete]);

    const result = await sendOnboardingReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("sends email and push for members with incomplete requirements", async () => {
    mockFetchAllMemberReadiness.mockResolvedValue([buildMember()]);

    const result = await sendOnboardingReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alice@test.com",
        emailType: "onboarding_reminder",
        memberId: "m1",
      }),
    );
    expect(mockSendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["m1"],
        title: "Onboarding reminder",
        category: "onboarding_reminder",
      }),
    );
  });

  it("does not send push and does not increment sent when email fails", async () => {
    mockFetchAllMemberReadiness.mockResolvedValue([buildMember()]);
    mockSendEmail.mockResolvedValue({ success: false });

    const result = await sendOnboardingReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it("uses 'there' as firstName when member.name is null (line 162 ?? branch)", async () => {
    mockFetchAllMemberReadiness.mockResolvedValue([{ ...buildMember(), name: null }]);

    const result = await sendOnboardingReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "alice@test.com" }));
  });

  it("uses plural 'items' in push body when member has more than one pending requirement (line 187 's' branch)", async () => {
    const memberWithTwoIncomplete = buildMember();
    // Add a second incomplete requirement in the shelter gate
    memberWithTwoIncomplete.gateResults.shelter = {
      requirements: [
        { status: "incomplete", label: "Assign Shelter", actionUrl: "/member/shelter", actionLabel: "Pick" },
      ],
    };
    mockFetchAllMemberReadiness.mockResolvedValue([memberWithTwoIncomplete]);

    const result = await sendOnboardingReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendPush).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("items") }));
  });

  it("processes multiple members independently", async () => {
    mockFetchAllMemberReadiness.mockResolvedValue([
      buildMember({ id: "m1", email: "a@test.com" }),
      buildMember({ id: "m2", email: "b@test.com" }),
    ]);
    mockSendEmail.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false });

    const result = await sendOnboardingReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendEmail).toHaveBeenCalledTimes(2);
    expect(mockSendPush).toHaveBeenCalledTimes(1);
  });
});

// ── sendLogisticsUndecidedReminders ────────────────────────────────────

describe("sendLogisticsUndecidedReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendEmail.mockResolvedValue({ success: true });
  });

  it("returns { sent: 0 } when no attending members", async () => {
    mockQueryResult.mockResolvedValue({ data: [] });

    const result = await sendLogisticsUndecidedReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("skips members who have all logistics fields filled", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        {
          user_id: "u1",
          transport_mode: "car",
          arrival_date: "2026-08-01",
          departure_date: "2026-08-10",
          wants_bike_rental: true,
          cook_or_clean_preference: "cook",
          profiles: { name: "Alice", email: "alice@test.com", status: "active" },
        },
      ],
    });

    const result = await sendLogisticsUndecidedReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("sends to members with missing logistics fields", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        {
          user_id: "u1",
          transport_mode: null,
          arrival_date: null,
          departure_date: "2026-08-10",
          wants_bike_rental: null,
          cook_or_clean_preference: null,
          profiles: { name: "Alice Smith", email: "alice@test.com", status: "active" },
        },
      ],
    });

    const result = await sendLogisticsUndecidedReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alice@test.com",
        emailType: "logistics_undecided",
        memberId: "u1",
      }),
    );
    expect(mockSendPush).toHaveBeenCalledWith(
      expect.objectContaining({ category: "logistics_undecided", userIds: ["u1"] }),
    );
  });

  it("skips members missing email", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        {
          user_id: "u1",
          transport_mode: null,
          arrival_date: null,
          departure_date: null,
          wants_bike_rental: null,
          cook_or_clean_preference: null,
          profiles: { name: "Alice", email: null, status: "active" },
        },
      ],
    });

    const result = await sendLogisticsUndecidedReminders();

    expect(result).toEqual({ sent: 0 });
  });

  it("does not increment sent count or push when email send fails", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        {
          user_id: "u1",
          transport_mode: null,
          arrival_date: null,
          departure_date: null,
          wants_bike_rental: null,
          cook_or_clean_preference: null,
          profiles: { name: "Alice", email: "alice@test.com", status: "active" },
        },
      ],
    });
    mockSendEmail.mockResolvedValueOnce({ success: false });

    const result = await sendLogisticsUndecidedReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendPush).not.toHaveBeenCalled();
  });
});

// ── sendPhotoAvatarReminders ───────────────────────────────────────────

describe("sendPhotoAvatarReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendEmail.mockResolvedValue({ success: true });
  });

  it("returns { sent: 0 } when no matching members", async () => {
    mockQueryResult.mockResolvedValue({ data: [] });

    const result = await sendPhotoAvatarReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("sends email + push to members missing profile_photo_path", async () => {
    mockQueryResult.mockResolvedValue({
      data: [{ id: "u1", name: "Alice Smith", email: "alice@test.com", profile_photo_path: null }],
    });

    const result = await sendPhotoAvatarReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alice@test.com",
        emailType: "photo_avatar",
        memberId: "u1",
      }),
    );
    expect(mockSendPush).toHaveBeenCalledWith(expect.objectContaining({ category: "photo_avatar", userIds: ["u1"] }));
  });

  it("skips members with no email", async () => {
    mockQueryResult.mockResolvedValue({
      data: [{ id: "u1", name: "Alice", email: null, profile_photo_path: null }],
    });

    const result = await sendPhotoAvatarReminders();

    expect(result).toEqual({ sent: 0 });
  });

  it("does not increment sent count or push when email send fails", async () => {
    mockQueryResult.mockResolvedValue({
      data: [{ id: "u1", name: "Alice", email: "a@b.com", profile_photo_path: null }],
    });
    mockSendEmail.mockResolvedValueOnce({ success: false });

    const result = await sendPhotoAvatarReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendPush).not.toHaveBeenCalled();
  });
});

// ── sendPhotoFullsizeReminders ─────────────────────────────────────────

describe("sendPhotoFullsizeReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendEmail.mockResolvedValue({ success: true });
  });

  it("returns { sent: 0 } when no matching members", async () => {
    mockQueryResult.mockResolvedValue({ data: [] });

    const result = await sendPhotoFullsizeReminders();

    expect(result).toEqual({ sent: 0 });
  });

  it("sends to members with avatar but no original photo", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        {
          id: "u1",
          name: "Alice Smith",
          email: "alice@test.com",
          profile_photo_path: "/avatar.jpg",
          profile_photo_original_path: null,
        },
      ],
    });

    const result = await sendPhotoFullsizeReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alice@test.com",
        emailType: "photo_fullsize",
        memberId: "u1",
      }),
    );
    expect(mockSendPush).toHaveBeenCalledWith(expect.objectContaining({ category: "photo_fullsize", userIds: ["u1"] }));
  });

  it("does not increment sent count or push when email send fails", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        {
          id: "u1",
          name: "Alice",
          email: "a@b.com",
          profile_photo_path: "/avatar.jpg",
          profile_photo_original_path: null,
        },
      ],
    });
    mockSendEmail.mockResolvedValueOnce({ success: false });

    const result = await sendPhotoFullsizeReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendPush).not.toHaveBeenCalled();
  });
});

// ── sendAttendanceNudgeReminders ───────────────────────────────────────

describe("sendAttendanceNudgeReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendEmail.mockResolvedValue({ success: true });
  });

  it("returns { sent: 0 } when no undecided members", async () => {
    mockQueryResult.mockResolvedValue({ data: [] });

    const result = await sendAttendanceNudgeReminders();

    expect(result).toEqual({ sent: 0 });
  });

  it("sends to undecided attendance members", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        {
          user_id: "u1",
          attendance_response: "undecided",
          profiles: { name: "Alice Smith", email: "alice@test.com", status: "active" },
        },
      ],
    });

    const result = await sendAttendanceNudgeReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alice@test.com",
        emailType: "attendance_nudge",
        memberId: "u1",
      }),
    );
    expect(mockSendPush).toHaveBeenCalledWith(
      expect.objectContaining({ category: "attendance_nudge", userIds: ["u1"] }),
    );
  });

  it("skips undecided members with no email", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        {
          user_id: "u1",
          attendance_response: "undecided",
          profiles: { name: "Alice", email: null, status: "active" },
        },
      ],
    });

    const result = await sendAttendanceNudgeReminders();

    expect(result).toEqual({ sent: 0 });
  });

  it("does not increment sent count or push when email send fails", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        {
          user_id: "u1",
          attendance_response: "undecided",
          profiles: { name: "Alice", email: "a@b.com", status: "active" },
        },
      ],
    });
    mockSendEmail.mockResolvedValueOnce({ success: false });

    const result = await sendAttendanceNudgeReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendPush).not.toHaveBeenCalled();
  });
});
