import { assert, beforeEach, describe, expect, it, vi } from "vitest";

// ── Hoisted variables (available inside vi.mock factories) ──────────────────

const {
  mockSendEmail,
  mockSendBulkEmails,
  mockSendPush,
  mockSelectResults,
  tableChains,
  mockFrom,
  mockHasAdminRole,
  mockUnwrap,
} = vi.hoisted(() => {
  const mockSendEmail = vi.fn((..._args: unknown[]) => Promise.resolve({ success: true }));
  const mockSendBulkEmails = vi.fn((..._args: unknown[]) => Promise.resolve({ succeeded: 2, failed: 0, total: 2 }));
  const mockSendPush = vi.fn((..._args: unknown[]) => Promise.resolve());
  const mockHasAdminRole = vi.fn((..._args: unknown[]) => Promise.resolve(true));
  const mockUnwrap = vi.fn((result: { data: unknown; error: unknown } | null, _label: string) => {
    if (result?.error) throw new Error("Database error");
    return result?.data ?? null;
  });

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
    mockHasAdminRole,
    mockUnwrap,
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
  unwrap: (...args: Parameters<typeof mockUnwrap>) => mockUnwrap(...args),
}));

vi.mock("@/lib/auth/roles", () => ({
  hasAdminRole: (...args: unknown[]) => mockHasAdminRole(...args),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
  createServiceClient: vi.fn(() => ({
    from: mockFrom,
  })),
}));

// The payors read now goes through the facade, which needs the acting member's
// session token (PLA-1189). The default `legacy` backend then runs the same
// mocked Supabase read.
vi.mock("@/lib/playaos/token", () => ({
  getMemberToken: vi.fn().mockResolvedValue("test-token"),
}));

// ── Import actions under test ───────────────────────────────────────────────

import { getDuesTypePayors, sendBulkPaymentNudge, sendPaymentNudge } from "./actions";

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
    assert(!result.success);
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
    assert(!result.success);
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
    assert(!result.success);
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
    assert(result.success);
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
    assert(!result.success);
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

describe("getDuesTypePayors", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) {
      delete tableChains[key];
    }
    for (const key of Object.keys(mockSelectResults)) {
      delete mockSelectResults[key];
    }
    mockHasAdminRole.mockResolvedValue(true);
    mockUnwrap.mockImplementation((result: { data: unknown; error: unknown } | null, _label: string) => {
      if (result?.error) throw new Error("Database error");
      return result?.data ?? null;
    });
  });

  it("returns payors sorted by name", async () => {
    mockSelectResults.dues_payments = {
      data: [
        {
          id: "p2",
          total: 200,
          profile: { id: "u2", name: "Bob Smith", email: "bob@test.com" },
          payment: { payment_date: "2024-06-01", payment_status: "succeeded" },
        },
        {
          id: "p1",
          total: 100,
          profile: { id: "u1", name: "Alice Jones", email: "alice@test.com" },
          payment: { payment_date: "2024-05-01", payment_status: "succeeded" },
        },
      ],
      error: null,
    };

    const result = await getDuesTypePayors("base_dues", 2024);

    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data).toHaveLength(2);
    expect(result.data?.[0].name).toBe("Alice Jones");
    expect(result.data?.[1].name).toBe("Bob Smith");
  });

  it("filters out non-succeeded payments", async () => {
    mockSelectResults.dues_payments = {
      data: [
        {
          id: "p1",
          total: 100,
          profile: { id: "u1", name: "Alice", email: "alice@test.com" },
          payment: { payment_date: "2024-05-01", payment_status: "pending" },
        },
        {
          id: "p2",
          total: 200,
          profile: { id: "u2", name: "Bob", email: "bob@test.com" },
          payment: { payment_date: "2024-06-01", payment_status: "succeeded" },
        },
      ],
      error: null,
    };

    const result = await getDuesTypePayors("base_dues", 2024);

    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data).toHaveLength(1);
    expect(result.data?.[0].name).toBe("Bob");
  });

  it("filters out rows with missing profile", async () => {
    mockSelectResults.dues_payments = {
      data: [
        {
          id: "p1",
          total: 100,
          profile: null,
          payment: { payment_date: "2024-05-01", payment_status: "succeeded" },
        },
      ],
      error: null,
    };

    const result = await getDuesTypePayors("base_dues", 2024);

    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data).toHaveLength(0);
  });

  it("returns error for invalid dues type", async () => {
    const result = await getDuesTypePayors("invalid_type", 2024);

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain("Invalid dues type");
  });

  it("returns error for year out of range", async () => {
    const result = await getDuesTypePayors("base_dues", 1999);

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain("Invalid year");
  });

  it("returns error when user is not finance admin", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);

    const result = await getDuesTypePayors("base_dues", 2024);

    expect(result.success).toBe(false);
    assert(!result.success);
    expect(result.error).toContain("Finance admin access required");
  });

  it("returns error when database query fails", async () => {
    mockSelectResults.dues_payments = {
      data: null,
      error: { message: "connection error", code: "PGRST001" },
    };

    const result = await getDuesTypePayors("base_dues", 2024);

    expect(result.success).toBe(false);
  });

  it("maps payor fields correctly", async () => {
    mockSelectResults.dues_payments = {
      data: [
        {
          id: "payment-id-1",
          total: 350,
          profile: { id: "user-id-1", name: "Carol Danvers", email: "carol@test.com" },
          payment: { payment_date: "2024-07-04", payment_status: "succeeded" },
        },
      ],
      error: null,
    };

    const result = await getDuesTypePayors("patron_dues", 2024);

    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data?.[0]).toMatchObject({
      id: "payment-id-1",
      user_id: "user-id-1",
      name: "Carol Danvers",
      email: "carol@test.com",
      amount: 350,
      paid_at: "2024-07-04",
    });
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: getDuesTypePayors array/null branches
// ---------------------------------------------------------------------------

describe("getDuesTypePayors — branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
    mockHasAdminRole.mockResolvedValue(true);
    mockUnwrap.mockImplementation((result: { data: unknown; error: unknown } | null, _label: string) => {
      if (result?.error) throw new Error("Database error");
      return result?.data ?? null;
    });
  });

  // Branch: line 66 `data ?? []` right side — null data with no error
  it("returns empty array when DB query returns null data (line 66 ?? branch)", async () => {
    mockSelectResults.dues_payments = { data: null, error: null };
    mockUnwrap.mockImplementation(() => null); // no error, but returns null → ?? []
    const result = await getDuesTypePayors("base_dues", 2024);
    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data).toEqual([]);
  });

  // Branch: lines 68+69 `Array.isArray(row.profile/payment)` true branches — profile and payment as arrays
  it("extracts first element when profile and payment are arrays (lines 68+69 cond-expr true branches)", async () => {
    mockSelectResults.dues_payments = {
      data: [
        {
          id: "p-arr-1",
          total: 100,
          profile: [{ id: "u-arr-1", name: "Array Person", email: "array@test.com" }],
          payment: [{ payment_date: "2024-08-01", payment_status: "succeeded" }],
        },
      ],
      error: null,
    };
    const result = await getDuesTypePayors("base_dues", 2024);
    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data?.[0].name).toBe("Array Person");
    expect(result.data?.[0].paid_at).toBe("2024-08-01");
  });

  // Branch: lines 77+78+79 ?? right sides — profile missing id/name/email
  it("uses fallback values when profile has no id/name/email (lines 77+78+79 ?? branches)", async () => {
    // profile.id is undefined → ?? "" fires; but !!profile?.id is false → filtered out by filter()
    // Need to pass the filter: profile must have an id. Use one that passes filter for name/email fallbacks.
    mockSelectResults.dues_payments = {
      data: [
        {
          id: "p-partial",
          total: null, // → amount: 0
          profile: { id: "u-partial" }, // no name or email
          payment: { payment_date: null, payment_status: "succeeded" }, // payment_date null → paid_at: null
        },
      ],
      error: null,
    };
    const result = await getDuesTypePayors("base_dues", 2024);
    expect(result.success).toBe(true);
    assert(result.success);
    expect(result.data?.[0].user_id).toBe("u-partial");
    expect(result.data?.[0].name).toBe("Unknown"); // ?? "Unknown" right branch
    expect(result.data?.[0].email).toBeNull(); // ?? null right branch
    expect(result.data?.[0].amount).toBe(0); // ?? 0 right branch
    expect(result.data?.[0].paid_at).toBeNull(); // ?? null right branch
  });
});

// ---------------------------------------------------------------------------
// Branch coverage: sendPaymentNudge — null/zero amount_owed (B21 arm1)
// ---------------------------------------------------------------------------

describe("sendPaymentNudge — null amount_owed (B21 arm1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const key of Object.keys(tableChains)) delete tableChains[key];
    for (const key of Object.keys(mockSelectResults)) delete mockSelectResults[key];
  });

  it("uses 0 fallback when amount_owed is null (B21 arm1: null || 0)", async () => {
    mockSelectResults.user_payment_status = {
      data: {
        user_id: "user-null-owed",
        name: "Zero Owed",
        email: "zero@test.com",
        amount_owed: null, // B21 arm1: null || 0 uses right side
        amount_paid: null, // arm1 of amount_paid || 0 too
      },
      error: null,
    };

    const result = await sendPaymentNudge("user-null-owed");
    // Balance = (null || 0) - (null || 0) = 0; still sends notification
    expect(result.success).toBe(true);
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "zero@test.com", subject: "Payment Reminder: $0.00 due" }),
    );
    expect(mockSendPush).toHaveBeenCalledWith(expect.objectContaining({ userIds: ["user-null-owed"] }));
  });
});
