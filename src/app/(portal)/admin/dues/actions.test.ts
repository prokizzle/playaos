import { beforeEach, describe, expect, it, vi } from "vitest";

// ── Hoisted variables (available inside vi.mock factories) ──────────────────

const { mockSendEmail, mockSendBulkEmails, mockSendPush, mockSelectResults, tableChains, mockFrom } = vi.hoisted(() => {
  const mockSendEmail = vi.fn(() => Promise.resolve({ success: true }));
  const mockSendBulkEmails = vi.fn(() => Promise.resolve({ succeeded: 2, failed: 0, total: 2 }));
  const mockSendPush = vi.fn(() => Promise.resolve());

  const mockSelectResults: Record<string, { data: unknown; error: unknown }> = {};

  function makeChain(table: string) {
    const chain: Record<string, unknown> = {};
    chain.select = vi.fn(() => chain);
    chain.eq = vi.fn(() => chain);
    chain.in = vi.fn(() => chain);
    chain.single = vi.fn(() => {
      const result = mockSelectResults[table] ?? {
        data: null,
        error: null,
      };
      return Promise.resolve(result);
    });
    // biome-ignore lint/suspicious/noThenProperty: mock thenable for Supabase await
    chain.then = (resolve: (v: unknown) => void) => {
      const result = mockSelectResults[table] ?? {
        data: null,
        error: null,
      };
      return resolve(result);
    };
    return chain;
  }

  const tableChains: Record<string, ReturnType<typeof makeChain>> = {};

  function getTableChain(table: string) {
    if (!tableChains[table]) {
      tableChains[table] = makeChain(table);
    }
    return tableChains[table];
  }

  const mockFrom = vi.fn((table: string) => getTableChain(table));

  return {
    mockSendEmail,
    mockSendBulkEmails,
    mockSendPush,
    mockSelectResults,
    tableChains,
    mockFrom,
  };
});

// ── Mocks (must be before imports) ──────────────────────────────────────────

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("@/lib/email/client", () => ({
  sendEmail: (...args: unknown[]) => mockSendEmail(...args),
  sendBulkEmails: (...args: unknown[]) => mockSendBulkEmails(...args),
}));

vi.mock("@/lib/email/templates/payment-reminder", () => ({
  PaymentReminderEmail: vi.fn(() => "mock-email-element"),
}));

vi.mock("@/lib/storyblok/email-content", () => ({
  getEmailSendProps: vi.fn((_templateId: string, _vars: Record<string, string>, opts?: { defaultSubject?: string }) =>
    Promise.resolve({
      subject: opts?.defaultSubject ?? "Payment Reminder",
      baseContent: null,
      templateContent: null,
    }),
  ),
  fetchEmailBaseContent: vi.fn(() => Promise.resolve(null)),
  fetchEmailTemplateContent: vi.fn(() => Promise.resolve(null)),
  interpolateVariables: vi.fn((_template: string, _vars: Record<string, string>) => ""),
  interpolateTemplateContent: vi.fn((_content: unknown, _vars: Record<string, string>) => null),
}));

vi.mock("@/lib/notifications/push", () => ({
  sendPush: (...args: unknown[]) => mockSendPush(...args),
  pushNoop: vi.fn(),
}));

vi.mock("@/lib/errors/handler", () => ({
  withErrorHandling: vi.fn(async (fn: () => Promise<unknown>, _opts?: unknown) => {
    try {
      const data = await fn();
      return { success: true, data };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : "Unknown error",
      };
    }
  }),
}));

vi.mock("@/lib/errors/helpers", () => ({
  requireAuth: vi.fn(() => Promise.resolve({ id: "admin-123" })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => ({
    from: mockFrom,
  })),
}));

// ── Import actions under test ───────────────────────────────────────────────

import { sendBulkPaymentNudge, sendPaymentNudge } from "./actions";

// ── Tests ───────────────────────────────────────────────────────────────────

describe("sendPaymentNudge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) {
      delete tableChains[key];
    }
    for (const key of Object.keys(mockSelectResults)) {
      delete mockSelectResults[key];
    }
  });

  it("sends email and push notification on success", async () => {
    mockSelectResults.user_payment_status = {
      data: {
        user_id: "user-1",
        name: "Alice Smith",
        email: "alice@test.com",
        amount_owed: 500,
        amount_paid: 200,
      },
      error: null,
    };

    const result = await sendPaymentNudge("user-1");

    expect(result.success).toBe(true);
    expect(mockSendEmail).toHaveBeenCalledOnce();
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "alice@test.com",
        subject: "Payment Reminder: $300.00 due",
        memberId: "user-1",
        emailType: "payment_nudge",
      }),
    );
    expect(mockSendPush).toHaveBeenCalledOnce();
    expect(mockSendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: ["user-1"],
        title: "Payment Reminder",
        body: "You have $300.00 due",
        category: "payment_nudge",
      }),
    );
  });

  it("returns error when member is not found", async () => {
    mockSelectResults.user_payment_status = {
      data: null,
      error: { message: "not found" },
    };

    const result = await sendPaymentNudge("nonexistent");

    expect(result.success).toBe(false);
    expect(result.error).toBe("Member not found");
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it("returns error when member has no email", async () => {
    mockSelectResults.user_payment_status = {
      data: {
        user_id: "user-2",
        name: "Bob",
        email: null,
        amount_owed: 100,
        amount_paid: 0,
      },
      error: null,
    };

    const result = await sendPaymentNudge("user-2");

    expect(result.success).toBe(false);
    expect(result.error).toBe("Member missing email or name");
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("returns error when member has no name", async () => {
    mockSelectResults.user_payment_status = {
      data: {
        user_id: "user-3",
        name: null,
        email: "user3@test.com",
        amount_owed: 100,
        amount_paid: 0,
      },
      error: null,
    };

    const result = await sendPaymentNudge("user-3");

    expect(result.success).toBe(false);
    expect(result.error).toBe("Member missing email or name");
  });

  it("does not send push if user_id is null", async () => {
    mockSelectResults.user_payment_status = {
      data: {
        user_id: null,
        name: "Ghost",
        email: "ghost@test.com",
        amount_owed: 50,
        amount_paid: 0,
      },
      error: null,
    };

    const result = await sendPaymentNudge("null-user");

    if (result.success) {
      expect(mockSendPush).not.toHaveBeenCalled();
    }
  });
});

describe("sendBulkPaymentNudge", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) {
      delete tableChains[key];
    }
    for (const key of Object.keys(mockSelectResults)) {
      delete mockSelectResults[key];
    }
  });

  it("sends bulk emails and push notifications on success", async () => {
    mockSelectResults.user_payment_status = {
      data: [
        {
          user_id: "u1",
          name: "Alice",
          email: "alice@test.com",
          amount_owed: 500,
          amount_paid: 200,
        },
        {
          user_id: "u2",
          name: "Bob",
          email: "bob@test.com",
          amount_owed: 300,
          amount_paid: 0,
        },
      ],
      error: null,
    };

    const result = await sendBulkPaymentNudge(["u1", "u2"]);

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ sent: 2, failed: 0 });
    expect(mockSendBulkEmails).toHaveBeenCalledOnce();
    expect(mockSendPush).toHaveBeenCalledTimes(2);
  });

  it("returns error when query fails", async () => {
    mockSelectResults.user_payment_status = {
      data: null,
      error: { message: "DB error" },
    };

    const result = await sendBulkPaymentNudge(["u1"]);

    expect(result.success).toBe(false);
    expect(result.error).toBe("Failed to fetch member payment data");
    expect(mockSendBulkEmails).not.toHaveBeenCalled();
  });

  it("filters out members without email or name", async () => {
    mockSelectResults.user_payment_status = {
      data: [
        {
          user_id: "u1",
          name: "Alice",
          email: "alice@test.com",
          amount_owed: 100,
          amount_paid: 0,
        },
        {
          user_id: "u2",
          name: null,
          email: "bob@test.com",
          amount_owed: 100,
          amount_paid: 0,
        },
        {
          user_id: "u3",
          name: "Charlie",
          email: null,
          amount_owed: 100,
          amount_paid: 0,
        },
      ],
      error: null,
    };

    await sendBulkPaymentNudge(["u1", "u2", "u3"]);

    expect(mockSendBulkEmails).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ to: "alice@test.com" })]),
      "payment_nudge",
    );
    const emailArg = mockSendBulkEmails.mock.calls[0][0] as unknown[];
    expect(emailArg).toHaveLength(1);
  });

  it("sends push notifications even for members filtered from email", async () => {
    mockSelectResults.user_payment_status = {
      data: [
        {
          user_id: "u1",
          name: "Alice",
          email: "alice@test.com",
          amount_owed: 100,
          amount_paid: 0,
        },
        {
          user_id: "u2",
          name: null,
          email: null,
          amount_owed: 100,
          amount_paid: 0,
        },
      ],
      error: null,
    };

    await sendBulkPaymentNudge(["u1", "u2"]);

    // Push is sent for all members with user_id, regardless of email
    expect(mockSendPush).toHaveBeenCalledTimes(2);
  });
});
