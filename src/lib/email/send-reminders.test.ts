import { beforeEach, describe, expect, it, vi } from "vitest";

// ── Mocks ──────────────────────────────────────────────────────────────

const mockSendEmail = vi.fn();
vi.mock("./client", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
}));

vi.mock("./templates/payment-reminder", () => ({
  PaymentReminderEmail: (props: unknown) => props,
}));
vi.mock("./templates/document-reminder", () => ({
  DocumentReminderEmail: (props: unknown) => props,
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
  for (const method of ["select", "eq", "in", "gte", "not", "single", "limit"]) {
    chain[method] = vi.fn(() => chain);
  }
  chain.single.mockImplementation(() => mockSingle());
  // Make the chain thenable so `await supabase.from(...).select(...).in(...)` resolves
  // biome-ignore lint/suspicious/noThenProperty: mock Supabase thenable chain
  (chain as Record<string, unknown>).then = (resolve: (v: unknown) => void) =>
    Promise.resolve(mockQueryResult()).then(resolve);
  return chain;
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(() => {
    const chain = createChainableMock();
    return Promise.resolve({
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
    });
  }),
}));

import { sendDocumentReminders, sendPaymentReminders, sendShiftReminders } from "./send-reminders";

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
});

// ── sendShiftReminders ─────────────────────────────────────────────────

describe("sendShiftReminders", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendEmail.mockResolvedValue({ success: true });
  });

  it("returns { sent: 0 } when no signups for tomorrow", async () => {
    mockQueryResult.mockResolvedValue({ data: [] });

    const result = await sendShiftReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it("returns { sent: 0 } when data is null", async () => {
    mockQueryResult.mockResolvedValue({ data: null });

    const result = await sendShiftReminders();

    expect(result).toEqual({ sent: 0 });
  });

  it("sends push-only reminders for valid signups (no email on playa)", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        {
          id: "s1",
          profile: { id: "p1" },
          shift: {
            shift_date: "2026-09-01",
            start_time: "08:00:00",
            end_time: "12:00:00",
            shift_type: { name: "Kitchen" },
          },
        },
      ],
    });

    const result = await sendShiftReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockSendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["p1"],
        title: "Shift Tomorrow",
        body: "Kitchen is tomorrow at 08:00",
        category: "shift_reminder",
      }),
    );
  });

  it("skips signups with null profile or shift", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        {
          id: "s1",
          profile: null,
          shift: { shift_date: "2026-09-01", start_time: "08:00", end_time: "12:00", shift_type: { name: "Kitchen" } },
        },
        { id: "s2", profile: { id: "p1" }, shift: null },
      ],
    });

    const result = await sendShiftReminders();

    expect(result).toEqual({ sent: 0 });
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it("uses 'Your shift' as fallback when shift_type is null", async () => {
    mockQueryResult.mockResolvedValue({
      data: [
        {
          id: "s1",
          profile: { id: "p1" },
          shift: {
            shift_date: "2026-09-01",
            start_time: "09:00:00",
            end_time: "13:00:00",
            shift_type: null,
          },
        },
      ],
    });

    const result = await sendShiftReminders();

    expect(result).toEqual({ sent: 1 });
    expect(mockSendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        body: "Your shift is tomorrow at 09:00",
        category: "shift_reminder",
      }),
    );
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
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);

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
});
