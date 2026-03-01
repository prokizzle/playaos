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

vi.mock("@/lib/sanity/email-content", () => ({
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

  it("succeeds when member is found (no email/push — handled by third-party)", async () => {
    mockSelectResults.user_payment_status = {
      data: {
        user_id: "user-1",
      },
      error: null,
    };

    const result = await sendPaymentNudge("user-1");

    expect(result.success).toBe(true);
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockSendPush).not.toHaveBeenCalled();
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

  it("returns zero counts (no-op — handled by third-party)", async () => {
    const result = await sendBulkPaymentNudge(["u1", "u2"]);

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ sent: 0, failed: 0 });
    expect(mockSendBulkEmails).not.toHaveBeenCalled();
    expect(mockSendPush).not.toHaveBeenCalled();
  });

  it("returns zero counts for empty userIds", async () => {
    const result = await sendBulkPaymentNudge([]);

    expect(result.success).toBe(true);
    expect(result.data).toEqual({ sent: 0, failed: 0 });
  });
});
