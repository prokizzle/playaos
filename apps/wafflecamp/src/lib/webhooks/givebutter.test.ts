import { PostgrestError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

// Mock Sentry
vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
  captureMessage: vi.fn(),
}));

// Mock email
vi.mock("@/lib/email/client", () => ({
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("@/lib/email/templates/payment-confirmation", () => ({
  PaymentConfirmationEmail: vi.fn(() => "mock-email-template"),
}));

vi.mock("@/lib/email/templates/donation-thanks", () => ({
  DonationThanksEmail: vi.fn(() => "mock-donation-email"),
}));

vi.mock("@/lib/email/templates/ticket-invite", () => ({
  TicketInviteEmail: vi.fn(() => "mock-ticket-invite-email"),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
  logInfo: vi.fn(),
}));

vi.mock("@/lib/givebutter/client", () => ({
  GivebutterClient: vi.fn(function GivebutterClient() {
    return {
      getDiscountCode: vi.fn().mockResolvedValue({
        id: 123,
        campaign_id: 42,
        code: "TEST",
        type: "fixed",
        amount: 400,
        used: 1,
        uses: 1,
        active: false,
        starts_at: null,
        expires_at: null,
        created_at: "2026-06-03 21:23:19",
        updated_at: "2026-06-03 22:39:44",
      }),
    };
  }),
}));

vi.mock("@/lib/notifications/logistics", () => ({
  notifyAdminsOfMemberChange: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({
  EVENTS: { PAYMENT_RECEIVED: "Payment Received", TICKET_CREATED: "Ticket Created" },
  identifyFromDb: vi.fn(),
  track: vi.fn(),
}));

vi.mock("@/lib/notifications/push", () => ({
  sendPush: vi.fn().mockResolvedValue(undefined),
  pushNoop: vi.fn(),
}));

vi.mock("@/lib/payments/activate-if-paid", () => ({
  activateIfPaid: vi.fn().mockResolvedValue(false),
}));

vi.mock("@/lib/payments/member-dues-status", () => ({
  getMemberDuesStatus: vi.fn().mockResolvedValue({
    data: { has_paid_base_dues: false },
    error: null,
  }),
}));

vi.mock("@/lib/storyblok/email-content", () => ({
  getEmailSendProps: vi.fn((_templateId: string, _vars: Record<string, string>, opts?: { defaultSubject?: string }) =>
    Promise.resolve({
      subject: opts?.defaultSubject ?? "Payment received - Waffles & House",
      baseContent: null,
      templateContent: null,
    }),
  ),
}));

vi.stubEnv("NEXT_PUBLIC_APP_URL", "http://localhost:3000");

import { identifyFromDb, track } from "@/lib/analytics";
import { sendEmail } from "@/lib/email/client";
import { notifyAdminsOfMemberChange } from "@/lib/notifications/logistics";
import { sendPush } from "@/lib/notifications/push";
import { activateIfPaid } from "@/lib/payments/activate-if-paid";
import { getMemberDuesStatus, type MemberDuesStatus } from "@/lib/payments/member-dues-status";

import type { GivebutterPayload, GivebutterTicketPayload } from "./givebutter";
import {
  categorizeGivebutterLineItem,
  determineGivebutterDuesType,
  givebutterPaymentSchema,
  givebutterTicketSchema,
  processGivebutterPayment,
  processGivebutterRefundCreated,
  processGivebutterTicket,
} from "./givebutter";

// --- Constants ---
const PAYER = { id: "payer-user-id", name: "Alice Payer", email: "alice@example.com", status: "approved" };
const UNPAID_DUES_STATUS: MemberDuesStatus = {
  has_paid_base_dues: false,
  has_paid_rv_dues: false,
  owns_rv_shelter: false,
  rv_amperage: null,
  rv_type: null,
  total_paid: 0,
};
const PAID_DUES_STATUS: MemberDuesStatus = { ...UNPAID_DUES_STATUS, has_paid_base_dues: true };
type TransactionPayloadOverrides = Partial<GivebutterPayload["data"]> & { custom_rental_id?: string };

// --- Fixtures ---
function makeTicketPayload(overrides: Partial<GivebutterTicketPayload["data"]> = {}): GivebutterTicketPayload {
  return {
    event: "ticket.created",
    data: {
      id: "ticket-A",
      name: "Alice Payer",
      email: "alice@example.com",
      phone: "",
      price: 100,
      title: "Base Dues 2026",
      first_name: "Alice",
      last_name: "Payer",
      created_at: "2026-01-15T00:00:00Z",
      transaction_id: "txn-123",
      description: undefined,
      ...overrides,
    },
  };
}

function makeTransactionPayload(overrides: TransactionPayloadOverrides = {}): GivebutterPayload {
  return {
    event: "transaction.succeeded",
    data: {
      id: "txn-123",
      amount: 200,
      email: "alice@example.com",
      first_name: "Alice",
      last_name: "Payer",
      payment_method: "card",
      status: "succeeded",
      created_at: "2026-01-15T00:00:00Z",
      transactions: [
        {
          id: "txn-123",
          amount: 200,
          line_items: [
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 0, total: 100, quantity: 2 },
          ],
          refunded: false,
          refunded_at: null,
          captured: true,
          captured_at: "2026-01-15T00:00:00Z",
          fee: 5.8,
          payout: 194.2,
          donated: 0,
          fee_covered: false,
          is_recurring: false,
        },
      ],
      ...overrides,
    },
  };
}

function makeRefundPayload(overrides: Partial<GivebutterPayload["data"]> = {}): GivebutterPayload {
  return {
    event: "transaction.succeeded",
    data: {
      id: "txn-refund-1",
      amount: 200,
      email: "alice@example.com",
      first_name: "Alice",
      last_name: "Payer",
      payment_method: "card",
      status: "succeeded",
      created_at: "2026-01-15T00:00:00Z",
      transactions: [
        {
          id: "txn-refund-1",
          amount: 200,
          line_items: [
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 0, total: 100, quantity: 2 },
          ],
          refunded: true,
          refunded_at: "2026-02-01T00:00:00Z",
          captured: true,
          captured_at: "2026-01-15T00:00:00Z",
          fee: 5.8,
          payout: 194.2,
          donated: 0,
          fee_covered: false,
          is_recurring: false,
        },
      ],
      ...overrides,
    },
  };
}

// --- Supabase mock ---
// biome-ignore lint/suspicious/noExplicitAny: service client mock requires flexible shape
const mockSupabase: Record<string, any> = {};
type FromMock = Mock<(table: string) => unknown>;

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: vi.fn(() => mockSupabase),
}));

// NOTE: These tests were migrated from Drizzle to Supabase. The full test suite
// needs to be rewritten with Supabase mocks. The fixtures above are preserved
// for use in future Supabase-based tests.

/** Supabase/PostgREST-shaped error for mock chains (code optional). */
interface MockChainError {
  message: string;
  code?: string;
}

interface MockChainResult {
  data: unknown;
  error: MockChainError | null;
}

describe("Givebutter line item mapping", () => {
  it("categorizes ticket titles into payment categories", () => {
    expect(categorizeGivebutterLineItem("Base Dues 2026")).toBe("base_dues");
    expect(categorizeGivebutterLineItem("RV 30 Amp Add-on")).toBe("rv_dues");
    expect(categorizeGivebutterLineItem("Trailer Parking")).toBe("rv_dues");
    expect(categorizeGivebutterLineItem("Donation Gift")).toBe("donation");
    expect(categorizeGivebutterLineItem("Kitchen Sponsorship")).toBe("other");
  });

  it("maps ticket titles to the specific dues_type enum", () => {
    expect(determineGivebutterDuesType("Patron Dues")).toBe("patron_dues");
    expect(determineGivebutterDuesType("Supporter Dues")).toBe("supporter_dues");
    expect(determineGivebutterDuesType("Standard Dues")).toBe("standard_dues");
    expect(determineGivebutterDuesType("Base Dues")).toBe("base_dues");
    expect(determineGivebutterDuesType("RV 50 Amp")).toBe("rv_50amp");
    expect(determineGivebutterDuesType("30 Amp RV")).toBe("rv_30amp");
    expect(determineGivebutterDuesType("RV Trailer")).toBe("rv_30amp");
    expect(determineGivebutterDuesType("Donation Gift")).toBe("donation");
    expect(determineGivebutterDuesType("Coffee Crew")).toBe("other");
  });
});

describe("givebutterPaymentSchema — Givebutter quirks", () => {
  // Real Givebutter webhooks ship `fee_covered: 0` (number) inside transactions,
  // not `false` (boolean). The strict boolean schema rejected these and the
  // route returned 400, so legitimate payments looked unprocessed in prod.
  it("accepts numeric fee_covered (0/1) inside transactions and normalizes to boolean", () => {
    const payload = {
      event: "transaction.succeeded",
      data: {
        id: "txn-1",
        amount: 400,
        email: "x@example.com",
        first_name: "X",
        last_name: "Y",
        payment_method: "card",
        status: "succeeded",
        created_at: "2026-06-03T22:39:42+00:00",
        custom_fields: [],
        fee_covered: 0,
        transactions: [
          {
            id: "tr-1",
            amount: 400,
            line_items: [
              {
                type: "item",
                subtype: "ticket",
                description: "W&H Base Dues",
                price: 995,
                discount: 595,
                total: 400,
                quantity: 1,
              },
            ],
            refunded: false,
            refunded_at: null,
            captured: true,
            captured_at: "2026-06-03T22:39:44+00:00",
            fee: 11.9,
            payout: 400,
            donated: 388.1,
            fee_covered: 0,
            is_recurring: false,
          },
        ],
      },
    };
    const parsed = givebutterPaymentSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.data.transactions?.[0]?.fee_covered).toBe(false);
    }

    const truthy = {
      ...payload,
      data: { ...payload.data, transactions: [{ ...payload.data.transactions[0], fee_covered: 1 }] },
    };
    const parsedTruthy = givebutterPaymentSchema.safeParse(truthy);
    expect(parsedTruthy.success).toBe(true);
    if (parsedTruthy.success) {
      expect(parsedTruthy.data.data.transactions?.[0]?.fee_covered).toBe(true);
    }
  });

  it("accepts numeric fee_covered (Givebutter now sends dollar amounts)", () => {
    const payload = {
      event: "transaction.succeeded",
      data: {
        id: "txn-bad",
        amount: 100,
        email: "x@example.com",
        first_name: "X",
        last_name: "Y",
        payment_method: "card",
        status: "succeeded",
        created_at: "2026-06-03T22:39:42+00:00",
        transactions: [
          {
            id: "tr-bad",
            amount: 100,
            line_items: [{ type: "item", description: "Base Dues", price: 100, discount: 0, total: 100, quantity: 1 }],
            fee_covered: 2,
          },
        ],
      },
    };
    const parsed = givebutterPaymentSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.data.transactions?.[0]?.fee_covered).toBe(true);
    }
  });

  it("still accepts boolean fee_covered for older payload shapes", () => {
    const payload = {
      event: "transaction.succeeded",
      data: {
        id: "txn-2",
        amount: 100,
        email: "x@example.com",
        first_name: "X",
        last_name: "Y",
        payment_method: "card",
        status: "succeeded",
        created_at: "2026-06-03T22:39:42+00:00",
        transactions: [
          {
            id: "tr-2",
            amount: 100,
            line_items: [{ type: "item", description: "Base Dues", price: 100, discount: 0, total: 100, quantity: 1 }],
            fee_covered: true,
          },
        ],
      },
    };
    const parsed = givebutterPaymentSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.data.transactions?.[0]?.fee_covered).toBe(true);
    }
  });

  // Real Givebutter ticket.created payloads can omit the phone (sends `null`)
  // when the buyer didn't provide one. The strict `z.string()` schema
  // rejected the payload and the route returned 400.
  it("accepts null phone on ticket.created and normalizes to undefined", () => {
    const payload = {
      event: "ticket.created",
      data: {
        id: "34065740A0034",
        name: "Avery Stone",
        email: "avery.stone@example.com",
        phone: null,
        price: 995,
        title: "W&H Base Dues",
        first_name: "Avery",
        last_name: "Stone",
        created_at: "2026-06-03T22:39:46+00:00",
        transaction_id: "2JipAnge8wAgflUf",
        description: null,
      },
    };
    const parsed = givebutterTicketSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.data.phone).toBeUndefined();
    }
  });

  it("still accepts string phone on ticket.created", () => {
    const payload = {
      event: "ticket.created",
      data: {
        id: "78456342A0003",
        name: "Dana Shore",
        email: "dana@example.org",
        phone: "+13105550199",
        price: 1747,
        title: "W&H Standard Dues",
        first_name: "Dana",
        last_name: "Shore",
        created_at: "2026-06-03T01:23:10+00:00",
        transaction_id: "I7R30M2OoSBNEb2A",
        description: null,
      },
    };
    const parsed = givebutterTicketSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.data.phone).toBe("+13105550199");
    }
  });
});

describe("processGivebutterTicket — auto-create member", () => {
  // biome-ignore lint/suspicious/noExplicitAny: chain helper requires flexible shape
  function makeChain(result: MockChainResult): any {
    // biome-ignore lint/suspicious/noExplicitAny: chain self-reference
    let obj: any;
    obj = Object.assign(Promise.resolve(result), {
      single: vi.fn(() => Promise.resolve(result)),
      maybeSingle: vi.fn(() => Promise.resolve(result)),
      select: vi.fn(() => obj),
      eq: vi.fn(() => obj),
      in: vi.fn(() => obj),
      update: vi.fn(() => obj),
      insert: vi.fn(() => obj),
      upsert: vi.fn(() => obj),
      neq: vi.fn(() => obj),
      is: vi.fn(() => obj),
      order: vi.fn(() => obj),
      limit: vi.fn(() => Promise.resolve(result)),
    });
    return obj;
  }

  const NEW_USER_ID = "new-user-id";
  const MAGIC_LINK = "https://wafflecamp.com/auth?token=abc123";
  const NEW_PROFILE = { id: NEW_USER_ID, name: "Alice Payer", status: "active" };

  function buildHappyPathMock() {
    const profilesN = { n: 0 };
    let profileUpdateFn: ReturnType<typeof vi.fn> | undefined;

    mockSupabase.auth = {
      admin: {
        createUser: vi.fn().mockResolvedValue({ data: { user: { id: NEW_USER_ID } }, error: null }),
        deleteUser: vi.fn().mockResolvedValue({ error: null }),
        generateLink: vi.fn().mockResolvedValue({
          data: { properties: { action_link: MAGIC_LINK } },
          error: null,
        }),
      },
    };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      if (table === "profiles") {
        profilesN.n++;
        const n = profilesN.n;
        if (n === 1) {
          // processGivebutterTicket: attendee lookup → not found
          return { select: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        if (n === 2) {
          // createMemberFromTicket: update role/status
          profileUpdateFn = vi.fn(() => makeChain({ data: null, error: null }));
          return { update: profileUpdateFn };
        }
        // n === 3: createMemberFromTicket: final select → profile
        return { select: vi.fn(() => makeChain({ data: NEW_PROFILE, error: null })) };
      }
      if (table === "payments") {
        const lookupChain = makeChain({ data: null, error: null });
        const insertChain = makeChain({ data: { id: "pay-1", user_id: NEW_USER_ID }, error: null });
        return {
          select: vi.fn(() => lookupChain),
          insert: vi.fn(() => insertChain),
        };
      }
      if (table === "dues_payments") {
        return {
          select: vi.fn(() => makeChain({ data: [], error: null })),
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    return { getProfileUpdateFn: () => profileUpdateFn };
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates auth user, updates profile, and sends invite email when attendee is not found", async () => {
    const { getProfileUpdateFn } = buildHappyPathMock();
    const payload = makeTicketPayload({ email: "nobody@example.com" });

    const result = await processGivebutterTicket(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, userId: NEW_USER_ID });
    expect(mockSupabase.auth.admin.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "nobody@example.com",
        email_confirm: true,
        user_metadata: expect.objectContaining({ name: "Alice Payer" }),
      }),
    );
    expect(mockSupabase.auth.admin.generateLink).toHaveBeenCalledWith(
      expect.objectContaining({ type: "magiclink", email: "nobody@example.com" }),
    );
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ emailType: "ticket_invite", to: "nobody@example.com" }),
    );
    const profileUpdateFn = getProfileUpdateFn();
    expect(profileUpdateFn).toBeDefined();
    expect(profileUpdateFn).toHaveBeenCalledWith(expect.objectContaining({ role: "member", status: "active" }));
  });

  it("re-generates magic link and resends invite when email is already registered (retry recovery)", async () => {
    const EXISTING = { id: "existing-user-id", name: "Alice Payer", status: "active" };
    const profilesN = { n: 0 };

    mockSupabase.auth = {
      admin: {
        createUser: vi.fn().mockResolvedValue({
          data: null,
          error: { message: "A user with this email address has already been registered" },
        }),
        deleteUser: vi.fn().mockResolvedValue({ error: null }),
        generateLink: vi.fn().mockResolvedValue({
          data: { properties: { action_link: MAGIC_LINK } },
          error: null,
        }),
      },
    };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      if (table === "profiles") {
        profilesN.n++;
        const n = profilesN.n;
        // n=1: processGivebutterTicket attendee lookup → not found
        // n=2: createMemberFromTicket dedup lookup → existing profile
        // n=3: createMemberFromTicket heal profile update → success
        // n=4: createMemberFromTicket final select → existing profile
        if (n === 3) {
          return { update: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        return { select: vi.fn(() => makeChain({ data: n === 1 ? null : EXISTING, error: null })) };
      }
      if (table === "payments") {
        const lookupChain = makeChain({ data: null, error: null });
        const insertChain = makeChain({ data: { id: "pay-1", user_id: "existing-user-id" }, error: null });
        return {
          select: vi.fn(() => lookupChain),
          insert: vi.fn(() => insertChain),
        };
      }
      if (table === "dues_payments") {
        return {
          select: vi.fn(() => makeChain({ data: [], error: null })),
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: [], error: null })),
        };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload({ email: "nobody@example.com" });
    const result = await processGivebutterTicket(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, userId: "existing-user-id" });
    expect(mockSupabase.auth.admin.createUser).toHaveBeenCalledOnce();
    // Dedup falls through — magic link re-generated and invite resent so retries can recover
    expect(mockSupabase.auth.admin.generateLink).toHaveBeenCalledWith(
      expect.objectContaining({ type: "magiclink", email: "nobody@example.com" }),
    );
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ emailType: "ticket_invite", to: "nobody@example.com", memberId: "existing-user-id" }),
    );
  });

  it("does not insert into payments when a row already exists for the Givebutter transaction", async () => {
    const paymentsInsert = vi.fn(() => makeChain({ data: null, error: { message: "should not insert", code: "XX" } }));

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      if (table === "profiles") {
        return { select: vi.fn(() => makeChain({ data: PAYER, error: null })) };
      }
      if (table === "payments") {
        return {
          select: vi.fn(() =>
            makeChain({
              data: { id: "pay-existing", user_id: PAYER.id },
              error: null,
            }),
          ),
          insert: paymentsInsert,
        };
      }
      if (table === "dues_payments") {
        return {
          select: vi.fn(() => makeChain({ data: [], error: null })),
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload();
    const result = await processGivebutterTicket(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, userId: PAYER.id });
    expect(paymentsInsert).not.toHaveBeenCalled();
  });

  it("re-selects payment after unique constraint on concurrent payment insert", async () => {
    const profilesN = { n: 0 };
    const raced = { id: "pay-raced", user_id: NEW_USER_ID };
    const paymentsCall = { n: 0 };

    mockSupabase.auth = {
      admin: {
        createUser: vi.fn().mockResolvedValue({ data: { user: { id: NEW_USER_ID } }, error: null }),
        deleteUser: vi.fn().mockResolvedValue({ error: null }),
        generateLink: vi.fn().mockResolvedValue({
          data: { properties: { action_link: MAGIC_LINK } },
          error: null,
        }),
      },
    };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      if (table === "profiles") {
        profilesN.n++;
        const n = profilesN.n;
        if (n === 1) {
          return { select: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        if (n === 2) {
          return { update: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        return { select: vi.fn(() => makeChain({ data: NEW_PROFILE, error: null })) };
      }
      if (table === "payments") {
        paymentsCall.n++;
        const c = paymentsCall.n;
        if (c === 1) {
          return {
            select: vi.fn(() => makeChain({ data: null, error: null })),
          };
        }
        if (c === 2) {
          return {
            insert: vi.fn(() => makeChain({ data: null, error: { code: "23505", message: "duplicate" } })),
          };
        }
        if (c === 3) {
          return {
            select: vi.fn(() => makeChain({ data: raced, error: null })),
          };
        }
        throw new Error(`unexpected payments from() call ${c}`);
      }
      if (table === "dues_payments") {
        return {
          select: vi.fn(() => makeChain({ data: [], error: null })),
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload({ email: "nobody@example.com" });
    const result = await processGivebutterTicket(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, userId: NEW_USER_ID });
    expect(paymentsCall.n).toBe(3);
  });

  it("rolls back auth user when profile update fails", async () => {
    const profilesN = { n: 0 };

    mockSupabase.auth = {
      admin: {
        createUser: vi.fn().mockResolvedValue({ data: { user: { id: NEW_USER_ID } }, error: null }),
        deleteUser: vi.fn().mockResolvedValue({ error: null }),
        generateLink: vi.fn(),
      },
    };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      if (table === "profiles") {
        profilesN.n++;
        if (profilesN.n === 1) {
          // processGivebutterTicket: attendee lookup → not found
          return { select: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        // createMemberFromTicket: update → DB error
        return { update: vi.fn(() => makeChain({ data: null, error: { message: "DB constraint violation" } })) };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload({ email: "nobody@example.com" });

    await expect(processGivebutterTicket(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to update profile for nobody@example.com",
    );
    expect(mockSupabase.auth.admin.deleteUser).toHaveBeenCalledWith(NEW_USER_ID);
  });

  it("throws and lets Givebutter retry when magic link generation fails", async () => {
    const profilesN = { n: 0 };

    mockSupabase.auth = {
      admin: {
        createUser: vi.fn().mockResolvedValue({ data: { user: { id: NEW_USER_ID } }, error: null }),
        deleteUser: vi.fn().mockResolvedValue({ error: null }),
        generateLink: vi.fn().mockResolvedValue({
          data: null,
          error: { message: "Rate limit exceeded" },
        }),
      },
    };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      if (table === "profiles") {
        profilesN.n++;
        if (profilesN.n === 1) {
          return { select: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        return { update: vi.fn(() => makeChain({ data: null, error: null })) };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload({ email: "nobody@example.com" });

    await expect(processGivebutterTicket(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to generate magic link for nobody@example.com",
    );
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("throws immediately when createUser returns a non-dedup error (line 137)", async () => {
    mockSupabase.auth = {
      admin: {
        createUser: vi.fn().mockResolvedValue({
          data: null,
          error: { message: "Database connection timeout" },
        }),
        deleteUser: vi.fn().mockResolvedValue({ error: null }),
        generateLink: vi.fn(),
      },
    };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload({ email: "nobody@example.com" });

    await expect(processGivebutterTicket(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to create auth user for nobody@example.com: Database connection timeout",
    );
  });

  it("throws when dedup heal profile update fails (lines 157-158)", async () => {
    const EXISTING = { id: "existing-user-id", name: "Alice Payer", status: "active" };
    const profilesN = { n: 0 };

    mockSupabase.auth = {
      admin: {
        createUser: vi.fn().mockResolvedValue({
          data: null,
          error: { message: "A user with this email address has already been registered" },
        }),
        deleteUser: vi.fn().mockResolvedValue({ error: null }),
        generateLink: vi.fn(),
      },
    };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      if (table === "profiles") {
        profilesN.n++;
        const n = profilesN.n;
        if (n === 1) {
          return { select: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        if (n === 2) {
          return { select: vi.fn(() => makeChain({ data: EXISTING, error: null })) };
        }
        return {
          update: vi.fn(() => makeChain({ data: null, error: { message: "Heal update failed" } })),
        };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload({ email: "nobody@example.com" });

    await expect(processGivebutterTicket(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to heal profile for nobody@example.com: Heal update failed",
    );
  });

  it("throws when payment insert returns null data with no error (line 342)", async () => {
    const profilesN = { n: 0 };

    mockSupabase.auth = {
      admin: {
        createUser: vi.fn().mockResolvedValue({ data: { user: { id: NEW_USER_ID } }, error: null }),
        deleteUser: vi.fn().mockResolvedValue({ error: null }),
        generateLink: vi.fn().mockResolvedValue({
          data: { properties: { action_link: MAGIC_LINK } },
          error: null,
        }),
      },
    };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      if (table === "profiles") {
        profilesN.n++;
        const n = profilesN.n;
        if (n === 1) {
          return { select: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        if (n === 2) {
          return { update: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        return { select: vi.fn(() => makeChain({ data: NEW_PROFILE, error: null })) };
      }
      if (table === "payments") {
        const noExisting = makeChain({ data: null, error: null });
        const nullInsert = makeChain({ data: null, error: null });
        return {
          select: vi.fn(() => noExisting),
          insert: vi.fn(() => nullInsert),
        };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload({ email: "nobody@example.com" });

    await expect(processGivebutterTicket(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to find or create payment for transaction",
    );
  });
});

describe("processGivebutterPayment — payer not found", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Supabase returns empty on all queries — payer not found
    mockSupabase.from = vi.fn(() => ({
      insert: vi.fn(() => ({
        select: vi.fn(() => ({
          single: vi.fn(() => Promise.resolve({ data: { id: "wh-1" }, error: null })),
          maybeSingle: vi.fn(() => Promise.resolve({ data: { id: "wh-1" }, error: null })),
        })),
      })),
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          // Both the email/profile lookups and the payments fallback use maybeSingle → no rows.
          single: vi.fn(() => Promise.resolve({ data: null, error: null })),
          maybeSingle: vi.fn(() => Promise.resolve({ data: null, error: null })),
        })),
      })),
      update: vi.fn(() => ({
        eq: vi.fn(() => Promise.resolve({ error: null })),
      })),
      // The unattributed payment is still recorded, with a null user.
      upsert: vi.fn(() => Promise.resolve({ data: { id: "pay-unmatched" }, error: null })),
    }));
  });

  it("records the payment with no member when the payer profile is not found", async () => {
    // A public donation, not a failure: throwing here 500s the webhook and both
    // Givebutter and the reconciliation cron replay it forever
    // (WAFFLES-ADMIN-84).
    const payload = makeTransactionPayload({ email: "unknown@example.com" });

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, unmatched: true });
  });
});

describe("processGivebutterPayment — payer email changed since checkout", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getMemberDuesStatus).mockResolvedValue({ data: UNPAID_DUES_STATUS, error: null, wasMissing: false });
    vi.mocked(activateIfPaid).mockResolvedValue(false);
  });

  // Regression for WAFFLES-ADMIN-84: a member edits their profile email after an
  // ACH checkout, so Givebutter still reports the OLD email and the email lookup
  // misses on the settlement replay. A pending payment row created at checkout
  // already records the transaction against the member's user_id — fall back to
  // it so the payment settles instead of throwing on every reconciliation pass.
  it("falls back to the existing payment row's user_id and settles the payment", async () => {
    const payload = makeTransactionPayload({
      id: "txn-email-changed",
      email: "old-givebutter-email@example.com",
      status: "succeeded",
      transactions: [{ id: "txn-email-changed", amount: 200, line_items: [], refunded: false, fee_covered: false }],
    });

    const paymentsUpsert = vi.fn(() => mkChain({ data: { id: "pay-settled" }, error: null }));
    let profilesSelectCount = 0;

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") {
        profilesSelectCount += 1;
        // 1st call: lookup by email → miss. Later calls: by id (fallback) + recipients → the member.
        const result = profilesSelectCount === 1 ? { data: null, error: null } : { data: PAYER, error: null };
        return { select: vi.fn(() => mkChain(result)) };
      }
      if (table === "payments") {
        return {
          // Fallback resolves the payer from the existing row's user_id.
          select: vi.fn(() => mkChain({ data: { user_id: PAYER.id }, error: null })),
          upsert: paymentsUpsert,
        };
      }
      if (table === "dues_payments") {
        return {
          select: vi.fn(() => mkChain({ data: [], error: null })),
          insert: vi.fn(() => mkChain({ data: null, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, userId: PAYER.id });
    expect(paymentsUpsert).toHaveBeenCalled();
  });

  it("surfaces a real DB error during payer lookup instead of reporting 'profile not found'", async () => {
    // A transient DB/permission error must fail the webhook (so it retries), not
    // be masked as a missing payer.
    const payload = makeTransactionPayload({ id: "txn-db-err", email: "x@example.com", status: "succeeded" });

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") {
        return { select: vi.fn(() => mkChain({ data: null, error: { message: "connection timeout" } })) };
      }
      return { select: vi.fn(() => mkChain({ data: null, error: null })) };
    });

    await expect(processGivebutterPayment(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to look up payer by email: connection timeout",
    );
  });
});

describe("processGivebutterPayment — normal payment side effects", () => {
  // biome-ignore lint/suspicious/noExplicitAny: chain helper for test mocks
  function makeChain(result: MockChainResult): any {
    // biome-ignore lint/suspicious/noExplicitAny: self-referential chain
    let obj: any;
    obj = Object.assign(Promise.resolve(result), {
      single: vi.fn(() => Promise.resolve(result)),
      maybeSingle: vi.fn(() => Promise.resolve(result)),
      select: vi.fn(() => obj),
      eq: vi.fn(() => obj),
      in: vi.fn(() => obj),
      update: vi.fn(() => obj),
      insert: vi.fn(() => obj),
      upsert: vi.fn(() => obj),
      is: vi.fn(() => obj),
      limit: vi.fn(() => Promise.resolve(result)),
    });
    return obj;
  }

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getMemberDuesStatus).mockResolvedValue({
      data: UNPAID_DUES_STATUS,
      error: null,
      wasMissing: false,
    });
    vi.mocked(activateIfPaid).mockResolvedValue(false);
  });

  it("sends donation-thanks email for donation-only payments", async () => {
    const payload = makeTransactionPayload({
      id: "txn-donation-1",
      amount: 50,
      transactions: [
        {
          id: "txn-donation-1",
          amount: 50,
          line_items: [{ type: "ticket", description: "Donation", price: 50, discount: 0, total: 50, quantity: 1 }],
          refunded: false,
          fee_covered: false,
        },
      ],
    });

    const recipientProfile = { id: PAYER.id, name: PAYER.name, email: PAYER.email };
    let duesPaymentsSelectCount = 0;
    let profilesSelectCount = 0;

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      if (table === "profiles") {
        profilesSelectCount += 1;
        if (profilesSelectCount === 1) {
          return { select: vi.fn(() => makeChain({ data: PAYER, error: null })) };
        }
        return { select: vi.fn(() => makeChain({ data: recipientProfile, error: null })) };
      }
      if (table === "payments") {
        return {
          upsert: vi.fn(() => makeChain({ data: { id: "pay-1" }, error: null })),
        };
      }
      if (table === "dues_payments") {
        duesPaymentsSelectCount += 1;
        if (duesPaymentsSelectCount === 1) {
          return {
            select: vi.fn(() => makeChain({ data: [], error: null })),
            insert: vi.fn(() => makeChain({ data: null, error: null })),
          };
        }
        return {
          select: vi.fn(() => makeChain({ data: [{ user_id: PAYER.id }], error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          insert: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, userId: PAYER.id });
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ emailType: "donation_thanks", to: PAYER.email }));
    expect(sendPush).toHaveBeenCalled();
  });

  it("sends partial payment confirmation when dues are not fully paid", async () => {
    const payload = makeTransactionPayload({
      id: "txn-partial-1",
      amount: 125,
      transactions: [
        {
          id: "txn-partial-1",
          amount: 125,
          line_items: [
            { type: "ticket", description: "Base Dues 2026", price: 125, discount: 0, total: 125, quantity: 1 },
          ],
          refunded: false,
          fee_covered: false,
        },
      ],
    });

    const recipientProfile = { id: PAYER.id, name: PAYER.name, email: PAYER.email };
    let duesPaymentsSelectCount = 0;
    let profilesSelectCount = 0;

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      if (table === "profiles") {
        profilesSelectCount += 1;
        if (profilesSelectCount === 1) {
          return { select: vi.fn(() => makeChain({ data: PAYER, error: null })) };
        }
        return { select: vi.fn(() => makeChain({ data: recipientProfile, error: null })) };
      }
      if (table === "payments") {
        return {
          upsert: vi.fn(() => makeChain({ data: { id: "pay-2" }, error: null })),
        };
      }
      if (table === "dues_payments") {
        duesPaymentsSelectCount += 1;
        if (duesPaymentsSelectCount === 1) {
          return {
            select: vi.fn(() => makeChain({ data: [], error: null })),
            insert: vi.fn(() => makeChain({ data: null, error: null })),
          };
        }
        return {
          select: vi.fn(() => makeChain({ data: [{ user_id: PAYER.id }], error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          insert: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, userId: PAYER.id });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ emailType: "payment_confirmation", to: PAYER.email }),
    );
    expect(sendPush).toHaveBeenCalledWith(
      expect.objectContaining({
        userIds: [PAYER.id],
        category: "payment_confirmation",
      }),
    );
  });

  it("updates existing dues, records discounts, reserves bike rentals, backfills payer, and sends full confirmations", async () => {
    vi.mocked(getMemberDuesStatus).mockResolvedValue({
      data: PAID_DUES_STATUS,
      error: null,
      wasMissing: false,
    });
    vi.mocked(activateIfPaid).mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const payload = makeTransactionPayload({
      id: "txn-full-coverage",
      amount: 350,
      custom_fields: { rental_id: "rental-1" },
      transactions: [
        {
          id: "txn-full-coverage",
          amount: 350,
          line_items: [
            { type: "fee", description: "Givebutter fee", price: 5, discount: 0, total: 5, quantity: 1 },
            { type: "ticket", description: "Base Dues 2026", price: 250, discount: 25, total: 225, quantity: 1 },
            {
              type: "ticket",
              subtype: "rv",
              description: "RV 50 Amp Add-on",
              price: 125,
              discount: 0,
              total: 125,
              quantity: 1,
            },
          ],
          fee_covered: false,
        },
      ],
    });

    const attendee = { id: "attendee-user-id", name: "Bob Attendee", email: "bob@example.com", status: "active" };
    let duesPaymentsCallCount = 0;
    let profilesCallCount = 0;
    let discountCodesCallCount = 0;
    const duesPaymentInserts = vi.fn(() => makeChain({ data: null, error: null }));
    const duesPaymentUpdates = vi.fn(() => makeChain({ data: null, error: null }));
    const bikeRentalUpdate = vi.fn(() => makeChain({ data: null, error: null }));

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      if (table === "profiles") {
        profilesCallCount += 1;
        if (profilesCallCount === 1) {
          return { select: vi.fn(() => makeChain({ data: PAYER, error: null })) };
        }
        if (profilesCallCount === 2) {
          return {
            select: vi.fn(() => makeChain({ data: { id: attendee.id, status: attendee.status }, error: null })),
          };
        }
        if (profilesCallCount === 3) {
          return { select: vi.fn(() => makeChain({ data: { id: PAYER.id, status: PAYER.status }, error: null })) };
        }
        if (profilesCallCount === 4) {
          return { select: vi.fn(() => makeChain({ data: attendee, error: null })) };
        }
        return {
          select: vi.fn(() => makeChain({ data: { id: PAYER.id, name: null, email: PAYER.email }, error: null })),
        };
      }
      if (table === "payments") {
        return {
          upsert: vi.fn(() => makeChain({ data: { id: "pay-full" }, error: null })),
        };
      }
      if (table === "dues_payments") {
        duesPaymentsCallCount += 1;
        if (duesPaymentsCallCount === 1) {
          return {
            select: vi.fn(() => makeChain({ data: [{ id: "due-existing" }], error: null })),
            update: duesPaymentUpdates,
          };
        }
        if (duesPaymentsCallCount === 2) {
          return { update: duesPaymentUpdates };
        }
        if (duesPaymentsCallCount === 3) {
          return {
            select: vi.fn(() => makeChain({ data: [], error: null })),
            insert: duesPaymentInserts,
          };
        }
        if (duesPaymentsCallCount === 4) {
          return { insert: duesPaymentInserts };
        }
        if (duesPaymentsCallCount === 5) {
          return {
            select: vi.fn(() =>
              makeChain({
                data: [
                  { id: "due-attendee", user_id: attendee.id },
                  { id: "due-payer", user_id: PAYER.id },
                  { id: "due-null", user_id: null },
                ],
                error: null,
              }),
            ),
          };
        }
        if (duesPaymentsCallCount === 6) {
          return { update: duesPaymentUpdates };
        }
        return {
          select: vi.fn(() =>
            makeChain({
              data: [{ user_id: attendee.id }, { user_id: PAYER.id }, { user_id: null }],
              error: null,
            }),
          ),
        };
      }
      if (table === "scholarships") {
        return {
          select: vi.fn(() =>
            makeChain({ data: { id: "scholarship-1", givebutter_discount_code_id: 123 }, error: null }),
          ),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      if (table === "discount_codes") {
        discountCodesCallCount += 1;
        if (discountCodesCallCount === 2) {
          return { select: vi.fn(() => makeChain({ data: { current_uses: null }, error: null })) };
        }
        return { update: vi.fn(() => makeChain({ data: null, error: null })) };
      }
      if (table === "discounts_applied") {
        return { upsert: vi.fn(() => makeChain({ data: null, error: null })) };
      }
      if (table === "bike_rentals") {
        return { update: bikeRentalUpdate };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, userId: PAYER.id });
    expect(duesPaymentInserts).toHaveBeenCalledTimes(1);
    expect(duesPaymentUpdates).toHaveBeenCalledTimes(2);
    expect(bikeRentalUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: "reserved", deposit_paid: true }));
    expect(activateIfPaid).toHaveBeenCalledWith(expect.anything(), attendee.id, new Date().getFullYear());
    expect(activateIfPaid).toHaveBeenCalledWith(expect.anything(), PAYER.id, new Date().getFullYear());
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ emailType: "payment_confirmation", to: attendee.email }),
    );
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ emailType: "payment_confirmation", to: PAYER.email }),
    );
  });

  it("marks the webhook failed when payment upsert returns no payment row", async () => {
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      if (table === "profiles") {
        return { select: vi.fn(() => makeChain({ data: PAYER, error: null })) };
      }
      if (table === "payments") {
        return { upsert: vi.fn(() => makeChain({ data: null, error: null })) };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeTransactionPayload({ id: "txn-missing-payment" });

    await expect(processGivebutterPayment(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to upsert payment for transaction: txn-missing-payment",
    );
  });

  it("throws when updating an existing dues payment fails", async () => {
    let duesPaymentsCallCount = 0;
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
          upsert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
        };
      }
      if (table === "profiles") {
        return { select: vi.fn(() => makeChain({ data: PAYER, error: null })) };
      }
      if (table === "payments") {
        return { upsert: vi.fn(() => makeChain({ data: { id: "pay-error" }, error: null })) };
      }
      if (table === "dues_payments") {
        duesPaymentsCallCount += 1;
        if (duesPaymentsCallCount === 1) {
          return { select: vi.fn(() => makeChain({ data: [{ id: "due-1" }], error: null })) };
        }
        return { update: vi.fn(() => makeChain({ data: null, error: { message: "dues update failed" } })) };
      }
      return {
        select: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeTransactionPayload({ id: "txn-dues-update-error" });

    await expect(processGivebutterPayment(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to update dues_payment: dues update failed",
    );
  });
});

// --- Refund test helpers ---

interface RefundMockOpts {
  existingPayment?: { id: string; user_id?: string | null } | null;
  payerProfile?: { id: string; name: string; email: string; status: string } | null;
  paymentStatus?: string;
  refundedDues?: Array<{ user_id: string; dues_type: string }>;
  linkedRentals?: Array<{ id: string; status: string }>;
  scholarship?: { id: string; givebutter_discount_code_id: number | null } | null;
  /** When true, the first profiles lookup (by email) misses, so the payer is
   * resolved from the existing payment row's user_id (email-drift case). */
  emailDrift?: boolean;
}

/**
 * Sets up `mockSupabase.from` for the refund flow.
 *
 * The refund path calls `from("payments")` up to 2 times:
 *   1. find existing payment by givebutter_transaction_id
 *   2. conditional update claim to refunded
 *
 * When existingPayment is null the path short-circuits: call 2 is an insert
 * of a refunded record (no processRefund call is made).
 */
function buildRefundMock(opts: RefundMockOpts = {}) {
  const {
    existingPayment = { id: "pay-1", user_id: PAYER.id },
    payerProfile = { ...PAYER },
    paymentStatus = "succeeded",
    refundedDues = [{ user_id: PAYER.id, dues_type: "base" }],
    linkedRentals = [] as Array<{ id: string; status: string }>,
    scholarship = null,
    emailDrift = false,
  } = opts;

  const paymentsN = { n: 0 };
  const profilesN = { n: 0 };

  // biome-ignore lint/suspicious/noExplicitAny: test chain helper requires flexible shape
  function makeChain(result: MockChainResult): any {
    // Extend a real Promise so `await chain` works natively and Biome's
    // noThenProperty rule (which targets plain-object `then`) doesn't fire.
    // biome-ignore lint/suspicious/noExplicitAny: chain self-reference
    let obj: any;
    obj = Object.assign(Promise.resolve(result), {
      single: vi.fn(() => Promise.resolve(result)),
      maybeSingle: vi.fn(() => Promise.resolve(result)),
      select: vi.fn(() => obj),
      eq: vi.fn(() => obj),
      in: vi.fn(() => obj),
      update: vi.fn(() => obj),
      insert: vi.fn(() => obj),
      upsert: vi.fn(() => obj),
      neq: vi.fn(() => obj),
    });
    return obj;
  }

  mockSupabase.from = vi.fn((table: string) => {
    if (table === "webhook_logs") {
      return {
        insert: vi.fn(() => makeChain({ data: { id: "log-1" }, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    }

    if (table === "payments") {
      paymentsN.n++;
      const n = paymentsN.n;

      if (n === 1) {
        // find existing by givebutter_transaction_id
        return { select: vi.fn(() => makeChain({ data: existingPayment, error: null })) };
      }
      if (n === 2 && existingPayment) {
        // conditional claim — no rows means another process already refunded it
        const claimed = ["succeeded", "pending"].includes(paymentStatus) ? [{ id: existingPayment.id }] : [];
        return {
          update: vi.fn(() => makeChain({ data: claimed, error: null })),
          select: vi.fn(() => makeChain({ data: claimed, error: null })),
        };
      }
      if (n === 2 && !existingPayment) {
        // no-existing-payment path: insert refunded record directly
        return { insert: vi.fn(() => makeChain({ data: null, error: null })) };
      }
      // n >= 3: re-lookup after empty claim (already-refunded path)
      const alreadyRefunded = !["succeeded", "pending"].includes(paymentStatus);
      return {
        update: vi.fn(() => makeChain({ data: null, error: null })),
        select: vi.fn(() =>
          makeChain({
            data: alreadyRefunded ? { id: "pay-1", payment_status: "refunded" } : null,
            error: null,
          }),
        ),
      };
    }

    if (table === "profiles") {
      profilesN.n++;
      // emailDrift: first lookup (by email) misses; later lookups (by user_id,
      // recipients) resolve to the member — mirrors a payer who changed email.
      const data = emailDrift && profilesN.n === 1 ? null : payerProfile;
      return { select: vi.fn(() => makeChain({ data, error: null })) };
    }

    if (table === "dues_payments") {
      return { update: vi.fn(() => makeChain({ data: refundedDues, error: null })) };
    }

    if (table === "bike_rentals") {
      return {
        select: vi.fn(() => makeChain({ data: linkedRentals, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    }

    if (table === "scholarships") {
      return {
        select: vi.fn(() => makeChain({ data: scholarship, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    }

    return {
      select: vi.fn(() => makeChain({ data: null, error: null })),
      insert: vi.fn(() => makeChain({ data: null, error: null })),
      update: vi.fn(() => makeChain({ data: null, error: null })),
    };
  });
}

function fromTables(): string[] {
  return (mockSupabase.from as FromMock).mock.calls.map(([t]: [string]) => t);
}

// --- Refund scenario tests ---

describe("processGivebutterPayment — refund scenarios", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("marks payment and dues as refunded, returns success with refund:true skipped:false", async () => {
    buildRefundMock();
    const payload = makeRefundPayload();
    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, refund: true, skipped: false });
    expect(fromTables().filter((t) => t === "payments")).toHaveLength(2);
    expect(fromTables()).toContain("dues_payments");
  });

  it("does NOT update member profile status on refund (deactivation is an admin decision)", async () => {
    buildRefundMock();
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload));

    // profiles is queried exactly once (lookup only), never updated
    expect(fromTables().filter((t) => t === "profiles")).toHaveLength(1);
  });

  it("returns skipped:true when payment is already refunded (idempotency)", async () => {
    buildRefundMock({ paymentStatus: "refunded" });
    const payload = makeRefundPayload();
    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, refund: true, skipped: true });
    // dues_payments must NOT be touched on the idempotent path
    expect(fromTables()).not.toContain("dues_payments");
  });

  it("inserts a refunded payment record when no prior payment exists", async () => {
    buildRefundMock({ existingPayment: null });
    const payload = makeRefundPayload();
    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, refund: true });
    expect((result as { skipped?: boolean }).skipped).toBeUndefined();
    // only 2 payments calls: find (null) + insert
    expect(fromTables().filter((t) => t === "payments")).toHaveLength(2);
  });

  it("reverts a reserved bike rental deposit to pending_payment", async () => {
    buildRefundMock({ linkedRentals: [{ id: "rental-1", status: "reserved" }] });
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload));

    // bike_rentals is called twice: select to find + update to revert
    expect(fromTables().filter((t) => t === "bike_rentals")).toHaveLength(2);
  });

  it("does NOT update a bike rental that is not in reserved status", async () => {
    buildRefundMock({ linkedRentals: [{ id: "rental-1", status: "checked_out" }] });
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload));

    // bike_rentals is called once (select only); non-reserved rentals are not reverted
    expect(fromTables().filter((t) => t === "bike_rentals")).toHaveLength(1);
  });

  it("reverts a used scholarship to assigned without touching legacy discount code", async () => {
    buildRefundMock({ scholarship: { id: "scholarship-1", givebutter_discount_code_id: 123 } });
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload));

    // scholarships: select + update; Givebutter code state is not mutated here
    expect(fromTables().filter((t) => t === "scholarships")).toHaveLength(2);
    expect(fromTables()).not.toContain("discount_codes");
  });

  it("calls identifyFromDb for all affected user IDs", async () => {
    buildRefundMock({
      refundedDues: [
        { user_id: PAYER.id, dues_type: "base" },
        { user_id: "other-user-id", dues_type: "rv" },
      ],
    });
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(identifyFromDb).toHaveBeenCalledWith(PAYER.id);
    expect(identifyFromDb).toHaveBeenCalledWith("other-user-id");
  });

  it("notifies admins with changeType: Payment Refund", async () => {
    buildRefundMock();
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        changeType: "Payment Refund",
        memberId: PAYER.id,
      }),
    );
  });

  it("includes the correct dues type in the admin notification", async () => {
    buildRefundMock({ refundedDues: [{ user_id: PAYER.id, dues_type: "rv" }] });
    const payload = makeRefundPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        changeDetails: expect.arrayContaining([expect.stringContaining("rv")]),
      }),
    );
  });

  it("handles refund of RV add-on without touching other dues (only rv in refundedDues)", async () => {
    buildRefundMock({ refundedDues: [{ user_id: PAYER.id, dues_type: "rv" }] });
    const payload = makeRefundPayload();
    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, refund: true, skipped: false });
    // identifyFromDb is still called for the payer
    expect(identifyFromDb).toHaveBeenCalledWith(PAYER.id);
  });
});

function makeRefundCreatedPayload() {
  return {
    event: "refund.created" as const,
    data: {
      id: 42,
      type: "refund",
      amount: 50,
      method: "card",
      reason: "duplicate",
      status: "succeeded",
      created_at: "2026-02-01T00:00:00Z",
      updated_at: "2026-02-01T00:00:00Z",
      transaction_id: 123,
    },
  };
}

function buildRefundCreatedMock(
  refundInsertError: MockChainError | null = null,
  webhookLogRow: { id: string } | null = { id: "log-1" },
) {
  const webhookUpdate = vi.fn(() => ({
    eq: vi.fn(() => Promise.resolve({ data: null, error: null })),
  }));
  const refundInsert = vi.fn(() => Promise.resolve({ data: null, error: refundInsertError }));

  mockSupabase.from = vi.fn((table: string) => {
    if (table === "webhook_logs") {
      return {
        insert: vi.fn(() => ({
          select: vi.fn(() => ({
            single: vi.fn(() => Promise.resolve({ data: webhookLogRow, error: null })),
            maybeSingle: vi.fn(() => Promise.resolve({ data: webhookLogRow, error: null })),
          })),
        })),
        update: webhookUpdate,
      };
    }

    if (table === "refund_events") {
      return {
        insert: refundInsert,
      };
    }

    throw new Error(`Unexpected table ${table}`);
  });

  return { webhookUpdate, refundInsert };
}

describe("processGivebutterRefundCreated", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("inserts a refund event and marks the webhook log processed", async () => {
    const { webhookUpdate } = buildRefundCreatedMock();
    const payload = makeRefundCreatedPayload();

    await processGivebutterRefundCreated(payload, JSON.stringify(payload));

    expect(mockSupabase.from).toHaveBeenCalledWith("refund_events");
    expect(webhookUpdate).toHaveBeenCalledWith(expect.objectContaining({ processing_status: "processed" }));
  });

  it("inserts refund_events with payload fields and parsed refund timestamp", async () => {
    const { refundInsert } = buildRefundCreatedMock();
    const payload = makeRefundCreatedPayload();

    await processGivebutterRefundCreated(payload, JSON.stringify(payload));

    expect(refundInsert).toHaveBeenCalledWith(
      expect.objectContaining({
        givebutter_refund_id: payload.data.id,
        givebutter_transaction_id: payload.data.transaction_id,
        amount: payload.data.amount,
        method: payload.data.method,
        reason: payload.data.reason,
        status: payload.data.status,
        refunded_at: new Date(payload.data.created_at).toISOString(),
        raw_payload: expect.any(Object),
      }),
    );
  });

  it("treats duplicate refund deliveries as processed", async () => {
    const { webhookUpdate } = buildRefundCreatedMock({ code: "23505", message: "duplicate key" });
    const payload = makeRefundCreatedPayload();

    await processGivebutterRefundCreated(payload, JSON.stringify(payload));

    expect(webhookUpdate).toHaveBeenCalledWith(expect.objectContaining({ processing_status: "processed" }));
  });

  it("records refund_event but skips webhook log completion when no webhook log id was returned", async () => {
    const { webhookUpdate, refundInsert } = buildRefundCreatedMock(null, null);
    const payload = makeRefundCreatedPayload();

    await processGivebutterRefundCreated(payload, JSON.stringify(payload));

    expect(refundInsert).toHaveBeenCalled();
    expect(webhookUpdate).not.toHaveBeenCalled();
  });

  it("marks the webhook log failed when refund insertion fails", async () => {
    const { webhookUpdate } = buildRefundCreatedMock({ code: "42501", message: "permission denied" });
    const payload = makeRefundCreatedPayload();

    await expect(processGivebutterRefundCreated(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to insert refund_event: permission denied",
    );
    expect(webhookUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        processing_status: "failed",
        error_message: "Failed to insert refund_event: permission denied",
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// processGivebutterPayment — successful payment side effects
// ---------------------------------------------------------------------------

const PAYER_PROFILE = { id: "payer-user-id", name: "Alice Payer", email: "alice@example.com", status: "active" };

// biome-ignore lint/suspicious/noExplicitAny: chain helper requires flexible shape
function makeSuccessChain(result: MockChainResult): any {
  // biome-ignore lint/suspicious/noExplicitAny: chain self-reference
  let obj: any;
  obj = Object.assign(Promise.resolve(result), {
    single: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    select: vi.fn(() => obj),
    eq: vi.fn(() => obj),
    in: vi.fn(() => obj),
    update: vi.fn(() => obj),
    insert: vi.fn(() => obj),
    upsert: vi.fn(() => obj),
    neq: vi.fn(() => obj),
    limit: vi.fn(() => Promise.resolve(result)),
  });
  return obj;
}

function buildSuccessfulPaymentMock(opts: { recipientProfileInSideEffects?: object | null } = {}) {
  const { recipientProfileInSideEffects = PAYER_PROFILE } = opts;

  const profilesN = { n: 0 };
  const duesPaymentsN = { n: 0 };

  mockSupabase.from = vi.fn((table: string) => {
    if (table === "webhook_logs") {
      return {
        insert: vi.fn(() => makeSuccessChain({ data: { id: "wh-1" }, error: null })),
        update: vi.fn(() => makeSuccessChain({ data: null, error: null })),
      };
    }

    if (table === "profiles") {
      profilesN.n++;
      const n = profilesN.n;
      // n=1: payer lookup, n=2: recipient profile for activation check
      // n=3+: recipient profile in side effects section (email sending)
      const profile = n >= 3 ? recipientProfileInSideEffects : PAYER_PROFILE;
      return { select: vi.fn(() => makeSuccessChain({ data: profile, error: null })) };
    }

    if (table === "payments") {
      // upsert → returns payment with id
      return { upsert: vi.fn(() => makeSuccessChain({ data: { id: "pay-1" }, error: null })) };
    }

    if (table === "dues_payments") {
      duesPaymentsN.n++;
      const n = duesPaymentsN.n;
      if (n === 1) {
        // find existing by payment_id + description → empty (no existing record)
        return { select: vi.fn(() => makeSuccessChain({ data: [], error: null })) };
      }
      if (n === 2) {
        // insert new dues_payment → success
        return { insert: vi.fn(() => makeSuccessChain({ data: null, error: null })) };
      }
      if (n === 3) {
        // backfill allDuesForPayment → empty (no backfill needed)
        return { select: vi.fn(() => makeSuccessChain({ data: [], error: null })) };
      }
      // n=4: collect recipientIds — return payer as recipient
      return { select: vi.fn(() => makeSuccessChain({ data: [{ user_id: PAYER_PROFILE.id }], error: null })) };
    }

    if (table === "scholarships") {
      return { select: vi.fn(() => makeSuccessChain({ data: null, error: null })) };
    }

    return {
      select: vi.fn(() => makeSuccessChain({ data: null, error: null })),
      insert: vi.fn(() => makeSuccessChain({ data: null, error: null })),
      update: vi.fn(() => makeSuccessChain({ data: null, error: null })),
    };
  });
}

describe("processGivebutterPayment — successful payment side effects", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getMemberDuesStatus).mockResolvedValue({ data: PAID_DUES_STATUS, error: null, wasMissing: false });
  });

  it("sends payment confirmation email and push for non-donation payment (fully paid)", async () => {
    buildSuccessfulPaymentMock();
    const payload = makeTransactionPayload(); // default: Base Dues line item, non-donation

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, userId: PAYER_PROFILE.id });
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ emailType: "payment_confirmation" }));
    expect(identifyFromDb).toHaveBeenCalledWith(PAYER_PROFILE.id);
  });

  it("sends payment_confirmation_partial email when dues are not fully paid", async () => {
    vi.mocked(getMemberDuesStatus).mockResolvedValue({ data: UNPAID_DUES_STATUS, error: null, wasMissing: false });
    buildSuccessfulPaymentMock();
    const payload = makeTransactionPayload();

    await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: expect.stringContaining("Payment received"),
      }),
    );
  });

  it("sends donation_thanks email when all line items are donations", async () => {
    buildSuccessfulPaymentMock();
    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-don-1",
          amount: 50,
          line_items: [
            {
              type: "ticket",
              description: "Donation to Waffles & House",
              price: 50,
              discount: 0,
              total: 50,
              quantity: 1,
            },
          ],
          refunded: false,
          refunded_at: null,
          captured: true,
          captured_at: "2026-01-15T00:00:00Z",
          fee: 0,
          payout: 50,
          donated: 50,
          fee_covered: false,
          is_recurring: false,
        },
      ],
    });

    await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ emailType: "donation_thanks" }));
  });

  it("continues to next recipient when profile is not found in side effects", async () => {
    buildSuccessfulPaymentMock({ recipientProfileInSideEffects: null });
    const payload = makeTransactionPayload();

    // Should not throw even when the recipient profile is missing
    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("logs error but continues when getMemberDuesStatus returns an error", async () => {
    const duesError = new PostgrestError({ message: "DB unavailable", details: "", hint: "", code: "" });
    vi.mocked(getMemberDuesStatus).mockResolvedValue({ data: UNPAID_DUES_STATUS, error: duesError, wasMissing: false });
    buildSuccessfulPaymentMock();
    const { logError } = await import("@/lib/errors/logger");
    const payload = makeTransactionPayload();

    // Should still send the email (hasPaidDues defaults to false)
    await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      duesError,
      expect.objectContaining({ action: "processGivebutterPayment.recipientDuesStatus" }),
    );
    expect(sendEmail).toHaveBeenCalled();
  });

  it("catches and logs per-recipient side effect errors without crashing the webhook", async () => {
    buildSuccessfulPaymentMock();
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error("SMTP error"));
    const { logError } = await import("@/lib/errors/logger");
    const payload = makeTransactionPayload();

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true });
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "processGivebutterPayment.sideEffects" }),
    );
  });
});

// ---------------------------------------------------------------------------
// Shared chain factory for additional coverage tests (includes is/order/limit)
// ---------------------------------------------------------------------------

// biome-ignore lint/suspicious/noExplicitAny: test chain helper
function mkChain(result: MockChainResult): any {
  // biome-ignore lint/suspicious/noExplicitAny: chain self-reference
  let obj: any;
  obj = Object.assign(Promise.resolve(result), {
    single: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    select: vi.fn(() => obj),
    eq: vi.fn(() => obj),
    in: vi.fn(() => obj),
    update: vi.fn(() => obj),
    insert: vi.fn(() => obj),
    upsert: vi.fn(() => obj),
    neq: vi.fn(() => obj),
    is: vi.fn(() => obj),
    order: vi.fn(() => obj),
    limit: vi.fn(() => Promise.resolve(result)),
  });
  return obj;
}

// ---------------------------------------------------------------------------
// processGivebutterTicket — replay mode
// ---------------------------------------------------------------------------

describe("processGivebutterTicket — replay mode (existingLogId)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resets the existing webhook_log row instead of inserting a new one", async () => {
    const webhookLogInsert = vi.fn(() => mkChain({ data: { id: "wh-new" }, error: null }));
    const webhookLogUpdate = vi.fn(() => mkChain({ data: null, error: null }));
    const duesN = { n: 0 };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") return { insert: webhookLogInsert, update: webhookLogUpdate };
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      if (table === "payments") {
        return { select: vi.fn(() => mkChain({ data: { id: "pay-1", user_id: PAYER.id }, error: null })) };
      }
      if (table === "dues_payments") {
        duesN.n++;
        if (duesN.n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) };
        // claim update → empty → insert path
        return {
          update: vi.fn(() => mkChain({ data: [], error: null })),
          insert: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload();
    const result = await processGivebutterTicket(payload, JSON.stringify(payload), "replay-log-id");

    expect(result).toMatchObject({ success: true });
    expect(webhookLogInsert).not.toHaveBeenCalled();
    // update should be called at least once (to reset the existing log row)
    expect(webhookLogUpdate).toHaveBeenCalled();
  });

  it("takes the claimed-dues path when claim update returns rows", async () => {
    const duesN = { n: 0 };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      if (table === "payments") {
        return { select: vi.fn(() => mkChain({ data: { id: "pay-1", user_id: PAYER.id }, error: null })) };
      }
      if (table === "dues_payments") {
        duesN.n++;
        if (duesN.n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) };
        // claim update → non-empty rows → claimed path (no insert)
        return { update: vi.fn(() => mkChain({ data: [{ id: "dp-claimed" }], error: null })) };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload();
    const result = await processGivebutterTicket(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true });
  });

  it("takes the existing-ticket update path when dues_payment already has this ticket_id", async () => {
    const duesUpdate = vi.fn(() => mkChain({ data: null, error: null }));
    const duesN = { n: 0 };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      if (table === "payments") {
        return { select: vi.fn(() => mkChain({ data: { id: "pay-1", user_id: PAYER.id }, error: null })) };
      }
      if (table === "dues_payments") {
        duesN.n++;
        if (duesN.n === 1) {
          // existingByTicket → already recorded for this ticket_id
          return { select: vi.fn(() => mkChain({ data: [{ id: "dp-existing" }], error: null })) };
        }
        // update attendee
        return { update: duesUpdate };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload();
    const result = await processGivebutterTicket(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true });
    expect(duesUpdate).toHaveBeenCalledWith({ user_id: PAYER.id });
  });
});

// ---------------------------------------------------------------------------
// processGivebutterPayment — replay mode + refund error paths
// ---------------------------------------------------------------------------

describe("processGivebutterPayment — replay mode and refund error paths", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resets existing webhook_log row instead of inserting in replay mode", async () => {
    const webhookLogInsert = vi.fn(() => mkChain({ data: { id: "wh-new" }, error: null }));
    const webhookLogUpdate = vi.fn(() => mkChain({ data: null, error: null }));

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") return { insert: webhookLogInsert, update: webhookLogUpdate };
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      if (table === "payments") return { upsert: vi.fn(() => mkChain({ data: { id: "pay-1" }, error: null })) };
      if (table === "dues_payments") {
        return {
          select: vi.fn(() => mkChain({ data: [], error: null })),
          insert: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "scholarships") return { select: vi.fn(() => mkChain({ data: null, error: null })) };
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTransactionPayload();
    const result = await processGivebutterPayment(payload, JSON.stringify(payload), "replay-log-id");

    expect(result).toMatchObject({ success: true });
    expect(webhookLogInsert).not.toHaveBeenCalled();
    expect(webhookLogUpdate).toHaveBeenCalled();
  });

  it("throws when an attributed payment's profile is missing rather than refunding it as unattributed", async () => {
    // user_id is set but no profile loads. payments.user_id is ON DELETE CASCADE,
    // so this is a data-integrity fault, not a public donation — treating it as
    // unattributed would skip the member's dues/scholarship/rental reversals.
    buildRefundMock({ payerProfile: null });
    const payload = makeRefundPayload();

    await expect(processGivebutterPayment(payload, JSON.stringify(payload))).rejects.toThrow("which has no profile");
  });

  it("refund: resolves payer via the existing payment row's user_id when email drifted", async () => {
    // Refund analogue of WAFFLES-ADMIN-84: payer changed their profile email, so
    // the email lookup misses, but the recorded payment row carries their user_id.
    buildRefundMock({ emailDrift: true });
    const payload = makeRefundPayload();

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, refund: true, userId: PAYER.id });
  });

  it("refund: flips an unattributed payment row without re-querying for a payer", async () => {
    // Existing row with no captured user_id and a drifted email → genuinely
    // unattributable (a recorded public donation), so only the payment status
    // moves; there are no dues or notifications to reverse.
    buildRefundMock({ existingPayment: { id: "pay-1", user_id: null }, payerProfile: null, emailDrift: true });
    const payload = makeRefundPayload();

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, refund: true, unmatched: true });
  });

  it("records a refund with no member when there is no existing payment row", async () => {
    buildRefundMock({ existingPayment: null, payerProfile: null });
    const payload = makeRefundPayload();

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, refund: true, unmatched: true });
  });

  it("throws when inserting refunded payment fails (no-existingPayment path)", async () => {
    const paymentsN = { n: 0 };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "log-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "payments") {
        paymentsN.n++;
        if (paymentsN.n === 1) return { select: vi.fn(() => mkChain({ data: null, error: null })) };
        // insert refunded record → error
        return { insert: vi.fn(() => mkChain({ data: null, error: { message: "DB error" } })) };
      }
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeRefundPayload();

    await expect(processGivebutterPayment(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to insert refunded payment:",
    );
  });

  it("throws when payment upsert returns null in normal payment flow", async () => {
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      if (table === "payments") return { upsert: vi.fn(() => mkChain({ data: null, error: null })) };
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTransactionPayload();

    await expect(processGivebutterPayment(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to upsert payment",
    );
  });
});

// ---------------------------------------------------------------------------
// processGivebutterPayment — line item branches
// ---------------------------------------------------------------------------

describe("processGivebutterPayment — line item branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getMemberDuesStatus).mockResolvedValue({ data: PAID_DUES_STATUS, error: null, wasMissing: false });
  });

  function buildPaymentMockWithDuesCapture() {
    const duesInsert = vi.fn(() => mkChain({ data: null, error: null }));
    const duesUpdate = vi.fn(() => mkChain({ data: null, error: null }));
    const duesN = { n: 0 };
    const profilesN = { n: 0 };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") {
        profilesN.n++;
        return { select: vi.fn(() => mkChain({ data: PAYER_PROFILE, error: null })) };
      }
      if (table === "payments") return { upsert: vi.fn(() => mkChain({ data: { id: "pay-1" }, error: null })) };
      if (table === "dues_payments") {
        duesN.n++;
        const n = duesN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) }; // existing check
        if (n === 2) return { insert: duesInsert };
        if (n === 3) return { select: vi.fn(() => mkChain({ data: [], error: null })) }; // backfill
        return { select: vi.fn(() => mkChain({ data: [{ user_id: PAYER_PROFILE.id }], error: null })) }; // recipientIds
      }
      if (table === "scholarships") return { select: vi.fn(() => mkChain({ data: null, error: null })) };
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    return { duesInsert, duesUpdate };
  }

  it("skips fee line items and does not insert dues_payment for them", async () => {
    const { duesInsert } = buildPaymentMockWithDuesCapture();

    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-1",
          amount: 100,
          line_items: [
            { type: "fee", description: "Platform fee", price: 3, discount: 0, total: 3, quantity: 1 },
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 0, total: 100, quantity: 1 },
          ],
          refunded: false,
          refunded_at: null,
          captured: true,
          captured_at: "2026-01-15T00:00:00Z",
          fee: 3,
          payout: 97,
          donated: 0,
          fee_covered: false,
          is_recurring: false,
        },
      ],
    });

    await processGivebutterPayment(payload, JSON.stringify(payload));

    // Only one dues insert (for the ticket), not two (fee was skipped)
    expect(duesInsert).toHaveBeenCalledOnce();
    expect(duesInsert).toHaveBeenCalledWith(expect.objectContaining({ description: "Base Dues 2026" }));
  });

  it("skips coverage line items (subtype: processing_fee)", async () => {
    const { duesInsert } = buildPaymentMockWithDuesCapture();

    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-1",
          amount: 100,
          line_items: [
            {
              type: "coverage",
              subtype: "processing_fee",
              description: "Fee coverage",
              price: 3,
              discount: 0,
              total: 3,
              quantity: 1,
            },
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 0, total: 100, quantity: 1 },
          ],
          refunded: false,
          refunded_at: null,
          captured: true,
          captured_at: "2026-01-15T00:00:00Z",
          fee: 0,
          payout: 100,
          donated: 0,
          fee_covered: true,
          is_recurring: false,
        },
      ],
    });

    await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(duesInsert).toHaveBeenCalledOnce();
  });

  it("updates existing dues_payment records instead of inserting when they already exist", async () => {
    const duesUpdateExisting = vi.fn(() => mkChain({ data: null, error: null }));
    const duesInsertNew = vi.fn(() => mkChain({ data: null, error: null }));
    const duesN = { n: 0 };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER_PROFILE, error: null })) };
      if (table === "payments") return { upsert: vi.fn(() => mkChain({ data: { id: "pay-1" }, error: null })) };
      if (table === "dues_payments") {
        duesN.n++;
        const n = duesN.n;
        if (n === 1) {
          // existing dues found for this payment+description
          return { select: vi.fn(() => mkChain({ data: [{ id: "dp-existing" }], error: null })) };
        }
        if (n === 2) return { update: duesUpdateExisting }; // update existing record
        if (n === 3) return { select: vi.fn(() => mkChain({ data: [], error: null })) }; // backfill
        return { select: vi.fn(() => mkChain({ data: [{ user_id: PAYER_PROFILE.id }], error: null })) };
      }
      if (table === "scholarships") return { select: vi.fn(() => mkChain({ data: null, error: null })) };
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: duesInsertNew,
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTransactionPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(duesUpdateExisting).toHaveBeenCalledWith(expect.objectContaining({ price: 100, discount: 0, total: 100 }));
    expect(duesInsertNew).not.toHaveBeenCalled();
  });

  it("backfills paid_by_user_id when attendee differs from payer", async () => {
    const backfillUpdate = vi.fn(() => mkChain({ data: null, error: null }));
    const duesN = { n: 0 };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER_PROFILE, error: null })) };
      if (table === "payments") return { upsert: vi.fn(() => mkChain({ data: { id: "pay-1" }, error: null })) };
      if (table === "dues_payments") {
        duesN.n++;
        const n = duesN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) }; // no existing
        if (n === 2) return { insert: vi.fn(() => mkChain({ data: null, error: null })) }; // insert dues
        if (n === 3) {
          // backfill query: returns a row with a different user_id
          return { select: vi.fn(() => mkChain({ data: [{ id: "dp-1", user_id: "other-user-id" }], error: null })) };
        }
        if (n === 4) return { update: backfillUpdate }; // backfill update
        return { select: vi.fn(() => mkChain({ data: [{ user_id: PAYER_PROFILE.id }], error: null })) };
      }
      if (table === "scholarships") return { select: vi.fn(() => mkChain({ data: null, error: null })) };
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTransactionPayload();
    await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(backfillUpdate).toHaveBeenCalledWith({ paid_by_user_id: PAYER_PROFILE.id });
  });

  it("auto-marks scholarship as used when totalDiscount > 0 and scholarship found", async () => {
    const scholarshipUpdate = vi.fn(() => mkChain({ data: null, error: null }));
    const duesN = { n: 0 };
    let scholarshipCallN = 0;

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER_PROFILE, error: null })) };
      if (table === "payments") return { upsert: vi.fn(() => mkChain({ data: { id: "pay-1" }, error: null })) };
      if (table === "dues_payments") {
        duesN.n++;
        const n = duesN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) };
        if (n === 2) return { insert: vi.fn(() => mkChain({ data: null, error: null })) };
        if (n === 3) return { select: vi.fn(() => mkChain({ data: [], error: null })) };
        return { select: vi.fn(() => mkChain({ data: [{ user_id: PAYER_PROFILE.id }], error: null })) };
      }
      if (table === "scholarships") {
        scholarshipCallN++;
        if (scholarshipCallN === 1) {
          return {
            select: vi.fn(() =>
              mkChain({ data: { id: "sch-1", givebutter_discount_code_id: 123, discount_amount: 20 }, error: null }),
            ),
          };
        }
        return { update: scholarshipUpdate };
      }
      if (table === "givebutter_active_tier") {
        return { select: vi.fn(() => mkChain({ data: { campaign_id: 999 }, error: null })) };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-1",
          amount: 80,
          line_items: [
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 20, total: 80, quantity: 1 },
          ],
          refunded: false,
          refunded_at: null,
          captured: true,
          captured_at: "2026-01-15T00:00:00Z",
          fee: 0,
          payout: 80,
          donated: 0,
          fee_covered: false,
          is_recurring: false,
        },
      ],
    });

    await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(scholarshipUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "used", givebutter_used: 1, givebutter_active: false }),
    );
  });

  it("updates scholarship snapshot without touching legacy discount tables", async () => {
    const scholarshipUpdate = vi.fn(() => mkChain({ data: null, error: null }));
    const duesN = { n: 0 };
    let scholarshipCallN = 0;

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER_PROFILE, error: null })) };
      if (table === "payments") return { upsert: vi.fn(() => mkChain({ data: { id: "pay-1" }, error: null })) };
      if (table === "dues_payments") {
        duesN.n++;
        const n = duesN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) };
        if (n === 2) return { insert: vi.fn(() => mkChain({ data: null, error: null })) };
        if (n === 3) return { select: vi.fn(() => mkChain({ data: [], error: null })) };
        return { select: vi.fn(() => mkChain({ data: [{ user_id: PAYER_PROFILE.id }], error: null })) };
      }
      if (table === "scholarships") {
        scholarshipCallN++;
        if (scholarshipCallN === 1) {
          return {
            select: vi.fn(() =>
              mkChain({ data: { id: "sch-1", givebutter_discount_code_id: 123, discount_amount: 20 }, error: null }),
            ),
          };
        }
        return { update: scholarshipUpdate };
      }
      if (table === "givebutter_active_tier") {
        return { select: vi.fn(() => mkChain({ data: { campaign_id: 999 }, error: null })) };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTransactionPayload({
      transactions: [
        {
          id: "txn-1",
          amount: 80,
          line_items: [
            { type: "ticket", description: "Base Dues 2026", price: 100, discount: 20, total: 80, quantity: 1 },
          ],
          refunded: false,
          refunded_at: null,
          captured: true,
          captured_at: "2026-01-15T00:00:00Z",
          fee: 0,
          payout: 80,
          donated: 0,
          fee_covered: false,
          is_recurring: false,
        },
      ],
    });

    await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(scholarshipUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "used", givebutter_used: 1, givebutter_active: false }),
    );
    expect((mockSupabase.from as FromMock).mock.calls.map(([table]) => table)).not.toContain("discount_codes");
    expect((mockSupabase.from as FromMock).mock.calls.map(([table]) => table)).not.toContain("discounts_applied");
  });

  it("updates bike_rental to reserved when custom_rental_id is present", async () => {
    const bikeRentalUpdate = vi.fn(() => mkChain({ data: null, error: null }));
    const duesN = { n: 0 };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER_PROFILE, error: null })) };
      if (table === "payments") return { upsert: vi.fn(() => mkChain({ data: { id: "pay-1" }, error: null })) };
      if (table === "dues_payments") {
        duesN.n++;
        const n = duesN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) };
        if (n === 2) return { insert: vi.fn(() => mkChain({ data: null, error: null })) };
        if (n === 3) return { select: vi.fn(() => mkChain({ data: [], error: null })) };
        return { select: vi.fn(() => mkChain({ data: [{ user_id: PAYER_PROFILE.id }], error: null })) };
      }
      if (table === "scholarships") return { select: vi.fn(() => mkChain({ data: null, error: null })) };
      if (table === "bike_rentals") return { update: bikeRentalUpdate };
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTransactionPayload({ custom_rental_id: "rental-42" });
    await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(bikeRentalUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: "reserved", deposit_paid: true }));
  });
});

// ---------------------------------------------------------------------------
// determineDuesType branches (via processGivebutterTicket title)
// ---------------------------------------------------------------------------

describe("determineDuesType and categorizeLineItem branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  /** Sets up a minimal mock and returns a spy on dues_payments.insert */
  function buildMinimalTicketMock() {
    const duesInsert = vi.fn(() => mkChain({ data: null, error: null }));
    const duesN = { n: 0 };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      if (table === "payments") {
        return { select: vi.fn(() => mkChain({ data: { id: "pay-1", user_id: PAYER.id }, error: null })) };
      }
      if (table === "dues_payments") {
        duesN.n++;
        const n = duesN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) }; // existingByTicket → empty
        if (n === 2) return { update: vi.fn(() => mkChain({ data: [], error: null })) }; // claim → empty
        return { insert: duesInsert }; // fresh insert
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    return duesInsert;
  }

  // categorizeLineItem needs BOTH "base" AND "dues" for "base_dues"; patron/supporter/standard → "other"
  const cases: Array<{ title: string; expectedDuesType: string; expectedCategory: string }> = [
    { title: "Patron Dues 2026", expectedDuesType: "patron_dues", expectedCategory: "other" },
    { title: "Supporter Dues 2026", expectedDuesType: "supporter_dues", expectedCategory: "other" },
    { title: "Standard Dues 2026", expectedDuesType: "standard_dues", expectedCategory: "other" },
    { title: "50 Amp RV Add-on", expectedDuesType: "rv_50amp", expectedCategory: "rv_dues" },
    { title: "30 Amp Add-on", expectedDuesType: "rv_30amp", expectedCategory: "rv_dues" },
    { title: "RV Trailer Space", expectedDuesType: "rv_30amp", expectedCategory: "rv_dues" },
    { title: "Donation to Waffles & House", expectedDuesType: "donation", expectedCategory: "donation" },
    { title: "General Contribution", expectedDuesType: "other", expectedCategory: "other" },
  ];

  for (const { title, expectedDuesType, expectedCategory } of cases) {
    it(`title "${title}" → dues_type="${expectedDuesType}" category="${expectedCategory}"`, async () => {
      const duesInsert = buildMinimalTicketMock();
      const payload = makeTicketPayload({ title });

      await processGivebutterTicket(payload, JSON.stringify(payload));

      expect(duesInsert).toHaveBeenCalledWith(
        expect.objectContaining({ dues_type: expectedDuesType, category: expectedCategory }),
      );
    });
  }
});

// ---------------------------------------------------------------------------
// processGivebutterPayment — remaining branch coverage
// ---------------------------------------------------------------------------

describe("processGivebutterTicket — createMemberFromTicket error paths", () => {
  const NEW_USER_ID = "new-member-id";
  const MAGIC_LINK = "https://wafflecamp.com/auth?token=abc";

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(sendEmail).mockResolvedValue({ success: true });
  });

  it("logs deleteUser error but still throws profileError when both fail", async () => {
    const profilesN = { n: 0 };
    const { logError } = await import("@/lib/errors/logger");

    mockSupabase.auth = {
      admin: {
        createUser: vi.fn().mockResolvedValue({ data: { user: { id: NEW_USER_ID } }, error: null }),
        deleteUser: vi.fn().mockResolvedValue({ error: { message: "delete failed" } }),
        generateLink: vi.fn(),
      },
    };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") {
        profilesN.n++;
        if (profilesN.n === 1) return { select: vi.fn(() => mkChain({ data: null, error: null })) };
        return { update: vi.fn(() => mkChain({ data: null, error: { message: "profile update error" } })) };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload({ email: "new@example.com" });

    await expect(processGivebutterTicket(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to update profile for new@example.com",
    );
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      expect.objectContaining({ message: "delete failed" }),
      expect.objectContaining({ action: "createMemberFromTicket.deleteUser" }),
    );
  });

  it("logs error but returns success when sendEmail fails after member creation", async () => {
    vi.mocked(sendEmail).mockResolvedValueOnce({ success: false, error: "SMTP timeout" });
    const { logError } = await import("@/lib/errors/logger");
    const profilesN = { n: 0 };
    const duesN = { n: 0 };

    mockSupabase.auth = {
      admin: {
        createUser: vi.fn().mockResolvedValue({ data: { user: { id: NEW_USER_ID } }, error: null }),
        deleteUser: vi.fn().mockResolvedValue({ error: null }),
        generateLink: vi.fn().mockResolvedValue({
          data: { properties: { action_link: MAGIC_LINK } },
          error: null,
        }),
      },
    };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") {
        profilesN.n++;
        const n = profilesN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: null, error: null })) }; // attendee lookup
        if (n === 2) return { update: vi.fn(() => mkChain({ data: null, error: null })) }; // profile update
        return {
          select: vi.fn(() => mkChain({ data: { id: NEW_USER_ID, name: "New User", status: "active" }, error: null })),
        };
      }
      if (table === "payments") {
        return { select: vi.fn(() => mkChain({ data: { id: "pay-1", user_id: null }, error: null })) };
      }
      if (table === "dues_payments") {
        duesN.n++;
        const n = duesN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) };
        return {
          update: vi.fn(() => mkChain({ data: [], error: null })),
          insert: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload({ email: "new@example.com" });
    const result = await processGivebutterTicket(payload, JSON.stringify(payload));

    // Member was created successfully; email failure is soft
    expect(result).toMatchObject({ success: true, userId: NEW_USER_ID });
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "createMemberFromTicket.sendEmail" }),
    );
  });
});

describe("processGivebutterTicket — lookup error paths", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws when attendee profile lookup returns a non-PGRST116 error", async () => {
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") {
        return { select: vi.fn(() => mkChain({ data: null, error: { code: "42P01", message: "table missing" } })) };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload();

    await expect(processGivebutterTicket(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to look up attendee profile",
    );
  });

  it("throws when payment lookup returns a non-PGRST116 error", async () => {
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      if (table === "payments") {
        return {
          select: vi.fn(() => mkChain({ data: null, error: { code: "42P01", message: "payments table missing" } })),
        };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload();

    await expect(processGivebutterTicket(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to look up payment for transaction",
    );
  });
});

describe("processGivebutterTicket — payment insert error paths", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws when payment insert fails with a non-unique-constraint error", async () => {
    const paymentsN = { n: 0 };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      if (table === "payments") {
        paymentsN.n++;
        if (paymentsN.n === 1) {
          return { select: vi.fn(() => mkChain({ data: null, error: null })) };
        }
        // insert fails with non-unique error
        return {
          insert: vi.fn(() => mkChain({ data: null, error: { code: "23502", message: "not-null violation" } })),
        };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload();

    await expect(processGivebutterTicket(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to insert payment for transaction",
    );
  });

  it("throws when re-select after unique-constraint conflict also fails", async () => {
    const paymentsN = { n: 0 };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      if (table === "payments") {
        paymentsN.n++;
        if (paymentsN.n === 1) {
          return { select: vi.fn(() => mkChain({ data: null, error: null })) };
        }
        if (paymentsN.n === 2) {
          // insert fails with unique constraint
          return { insert: vi.fn(() => mkChain({ data: null, error: { code: "23505", message: "duplicate" } })) };
        }
        // re-select after conflict also fails
        return { select: vi.fn(() => mkChain({ data: null, error: { message: "DB down" } })) };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload();

    await expect(processGivebutterTicket(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to resolve payment for transaction",
    );
  });
});

// ---------------------------------------------------------------------------
// processRefund — error path coverage (lines 954, 962)
// ---------------------------------------------------------------------------

describe("processGivebutterPayment — processRefund error paths", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("throws when reverting scholarship status fails (line 954 revertScholarshipError)", async () => {
    // scholarship found, revert update fails
    const paymentsN = { n: 0 };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "log-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "payments") {
        paymentsN.n++;
        const n = paymentsN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: { id: "pay-1" }, error: null })) };
        if (n === 2) return { update: vi.fn(() => mkChain({ data: [{ id: "pay-1" }], error: null })) };
        return { update: vi.fn(() => mkChain({ data: null, error: null })) };
      }
      if (table === "profiles") {
        return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      }
      if (table === "dues_payments") {
        return { update: vi.fn(() => mkChain({ data: [{ user_id: PAYER.id, dues_type: "base" }], error: null })) };
      }
      if (table === "bike_rentals") {
        return { select: vi.fn(() => mkChain({ data: [], error: null })) };
      }
      if (table === "scholarships") {
        // First call: select returns a used scholarship
        // Second call: update (revert) fails
        return {
          select: vi.fn(() => mkChain({ data: { id: "sch-1", givebutter_discount_code_id: null }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: { message: "Revert failed" } })),
        };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeRefundPayload();

    await expect(processGivebutterPayment(payload, JSON.stringify(payload))).rejects.toThrow(
      "Failed to revert scholarship: Revert failed",
    );
  });

  it("does not reactivate legacy discount code when scholarship reverts", async () => {
    const paymentsN = { n: 0 };

    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => mkChain({ data: { id: "log-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      if (table === "payments") {
        paymentsN.n++;
        const n = paymentsN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: { id: "pay-1" }, error: null })) };
        if (n === 2) return { update: vi.fn(() => mkChain({ data: [{ id: "pay-1" }], error: null })) };
        return { update: vi.fn(() => mkChain({ data: null, error: null })) };
      }
      if (table === "profiles") {
        return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      }
      if (table === "dues_payments") {
        return { update: vi.fn(() => mkChain({ data: [{ user_id: PAYER.id, dues_type: "base" }], error: null })) };
      }
      if (table === "bike_rentals") {
        return { select: vi.fn(() => mkChain({ data: [], error: null })) };
      }
      if (table === "scholarships") {
        return {
          select: vi.fn(() => mkChain({ data: { id: "sch-1", givebutter_discount_code_id: 123 }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });

    const payload = makeRefundPayload();

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, refund: true });
    expect(fromTables()).not.toContain("discount_codes");
  });

  it("uses payer.email as name when payer.name is falsy (line 982 || branch)", async () => {
    // payer has no name field
    buildRefundMock({ payerProfile: { id: PAYER.id, name: "", email: PAYER.email, status: "active" } });
    const payload = makeRefundPayload();

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, refund: true });
    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(expect.objectContaining({ memberName: PAYER.email }));
  });

  it("uses 'none' in notification when refundedDues is empty (line 990 || 'none' branch)", async () => {
    buildRefundMock({ refundedDues: [] });
    const payload = makeRefundPayload();

    await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(notifyAdminsOfMemberChange).toHaveBeenCalledWith(
      expect.objectContaining({
        changeDetails: expect.arrayContaining([expect.stringContaining("none")]),
      }),
    );
  });

  it("does NOT push payer into affectedUserIds when payer is already in the list (line 971 false branch)", async () => {
    // payer.id IS in refundedDues — so !affectedUserIds.includes(payer.id) is false
    buildRefundMock({ refundedDues: [{ user_id: PAYER.id, dues_type: "base" }] });
    const payload = makeRefundPayload();

    await processGivebutterPayment(payload, JSON.stringify(payload));

    // identifyFromDb should be called exactly once for payer (not twice)
    const calls = vi.mocked(identifyFromDb).mock.calls.filter(([id]) => id === PAYER.id);
    expect(calls).toHaveLength(1);
  });
});

describe("processGivebutterPayment — remaining branch coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getMemberDuesStatus).mockResolvedValue({ data: PAID_DUES_STATUS, error: null, wasMissing: false });
  });

  it("pushes recipient into activatedIds when activateIfPaid returns true", async () => {
    vi.mocked(activateIfPaid).mockResolvedValueOnce(true);
    buildSuccessfulPaymentMock();
    const payload = makeTransactionPayload();

    // Should succeed without throwing even when a recipient is activated
    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true });
    expect(activateIfPaid).toHaveBeenCalled();
  });

  it("pushes payer into affectedUserIds when payer is not in refunded dues list", async () => {
    // Refunded dues have a DIFFERENT user_id than payer — payer should be pushed in
    buildRefundMock({ refundedDues: [{ user_id: "another-user-id", dues_type: "base" }] });
    const payload = makeRefundPayload();

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true, refund: true });
    // Both the other user and the payer should be identified
    expect(identifyFromDb).toHaveBeenCalledWith("another-user-id");
    expect(identifyFromDb).toHaveBeenCalledWith(PAYER.id);
  });

  it("catches and logs errors thrown by track() in the outer side-effects block", async () => {
    vi.mocked(track).mockImplementationOnce(() => {
      throw new Error("track failed");
    });
    buildSuccessfulPaymentMock();
    const { logError } = await import("@/lib/errors/logger");
    const payload = makeTransactionPayload();

    const result = await processGivebutterPayment(payload, JSON.stringify(payload));

    expect(result).toMatchObject({ success: true });
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "processGivebutterPayment.sideEffects" }),
    );
  });
});

// ==========================================================================
// BRANCH COVERAGE BATCH 1: determineDuesType OR right-side + createMemberFromTicket
// ==========================================================================

describe("branch coverage — determineDuesType OR right-side (rv not amp)", () => {
  beforeEach(() => vi.clearAllMocks());

  // biome-ignore lint/suspicious/noExplicitAny: test helper
  function buildMinOrtMock(): any {
    const duesN = { n: 0 };
    const duesInsert = vi.fn(() => mkChain({ data: null, error: null }));
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs")
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      if (table === "payments")
        return { select: vi.fn(() => mkChain({ data: { id: "pay-1", user_id: PAYER.id }, error: null })) };
      if (table === "dues_payments") {
        duesN.n++;
        if (duesN.n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) };
        if (duesN.n === 2) return { update: vi.fn(() => mkChain({ data: [], error: null })) };
        return { insert: duesInsert };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });
    return duesInsert;
  }

  it('title "50 RV Space" maps to rv_50amp via rv branch (branch 12 side 2)', async () => {
    const ins = buildMinOrtMock();
    const p = makeTicketPayload({ title: "50 RV Space" });
    await processGivebutterTicket(p, JSON.stringify(p));
    expect(ins).toHaveBeenCalledWith(expect.objectContaining({ dues_type: "rv_50amp" }));
  });

  it('title "30 RV Space" maps to rv_30amp via rv branch (branch 14 side 2)', async () => {
    const ins = buildMinOrtMock();
    const p = makeTicketPayload({ title: "30 RV Space" });
    await processGivebutterTicket(p, JSON.stringify(p));
    expect(ins).toHaveBeenCalledWith(expect.objectContaining({ dues_type: "rv_30amp" }));
  });
});

// ==========================================================================
// BRANCH COVERAGE BATCH 2: createMemberFromTicket null/falsy fields
// ==========================================================================

const CMF_NEW_ID = "cmf-new-abc";
const CMF_MAGIC = "https://auth.example.com/magic-link";

describe("branch coverage — createMemberFromTicket null/falsy fields", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(sendEmail).mockResolvedValue({ success: true });
  });

  // Full mock for new-user (non-dedup) path through createMemberFromTicket + rest of processGivebutterTicket
  function buildNewUserCMFTMock(authOverrides: Record<string, unknown> = {}) {
    const profilesN = { n: 0 };
    const duesN = { n: 0 };
    mockSupabase.auth = {
      admin: {
        createUser: vi.fn().mockResolvedValue({ data: { user: { id: CMF_NEW_ID } }, error: null }),
        deleteUser: vi.fn().mockResolvedValue({ error: null }),
        generateLink: vi.fn().mockResolvedValue({ data: { properties: { action_link: CMF_MAGIC } }, error: null }),
        ...authOverrides,
      },
    };
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs")
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      if (table === "profiles") {
        profilesN.n++;
        const n = profilesN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: null, error: null })) }; // attendee not found
        if (n === 2) return { update: vi.fn(() => mkChain({ data: null, error: null })) }; // profile update
        return {
          select: vi.fn(() => mkChain({ data: { id: CMF_NEW_ID, name: "Alice", status: "active" }, error: null })),
        }; // getProfileById
      }
      if (table === "payments")
        return { select: vi.fn(() => mkChain({ data: { id: "pay-1", user_id: null }, error: null })) };
      if (table === "dues_payments") {
        duesN.n++;
        if (duesN.n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) };
        if (duesN.n === 2) return { update: vi.fn(() => mkChain({ data: [], error: null })) };
        return { insert: vi.fn(() => mkChain({ data: null, error: null })) };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });
  }

  it("first_name null hits ?? '' right sides + || name fallback (branches 19,20,21 + 28,29)", async () => {
    buildNewUserCMFTMock();
    // biome-ignore lint/suspicious/noExplicitAny: null field test
    const p = makeTicketPayload({ first_name: null as any, last_name: null as any, name: "Alice Payer" });
    const res = await processGivebutterTicket(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
    expect(mockSupabase.auth.admin.createUser).toHaveBeenCalledWith(
      expect.objectContaining({ user_metadata: expect.objectContaining({ name: "Alice Payer" }) }),
    );
  });

  it("dedup path throws when getProfileByEmail returns null (branch 24)", async () => {
    const profilesN = { n: 0 };
    mockSupabase.auth = {
      admin: {
        createUser: vi
          .fn()
          .mockResolvedValue({ data: null, error: { message: "This account has already been registered" } }),
        generateLink: vi.fn(),
        deleteUser: vi.fn(),
      },
    };
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs")
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      if (table === "profiles") {
        profilesN.n++;
        return { select: vi.fn(() => mkChain({ data: null, error: null })) }; // null for both attendee lookup and getProfileByEmail
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });
    const p = makeTicketPayload({ email: "dedup@example.com" });
    await expect(processGivebutterTicket(p, JSON.stringify(p))).rejects.toThrow(
      "Profile not found for existing user dedup@example.com",
    );
  });

  it("dedup path heal update has undefined first/last when null (branches 25,26)", async () => {
    const profilesN = { n: 0 };
    const duesN = { n: 0 };
    const healUpdate = vi.fn(() => mkChain({ data: null, error: null }));
    mockSupabase.auth = {
      admin: {
        createUser: vi
          .fn()
          .mockResolvedValue({ data: null, error: { message: "This account has already been registered" } }),
        generateLink: vi.fn().mockResolvedValue({ data: { properties: { action_link: CMF_MAGIC } }, error: null }),
        deleteUser: vi.fn(),
      },
    };
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs")
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      if (table === "profiles") {
        profilesN.n++;
        const n = profilesN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: null, error: null })) }; // attendee not found
        if (n === 2)
          return {
            select: vi.fn(() => mkChain({ data: { id: "existing-1", name: "Alice", status: "active" }, error: null })),
          }; // getProfileByEmail
        if (n === 3) return { update: healUpdate }; // heal update
        return {
          select: vi.fn(() => mkChain({ data: { id: "existing-1", name: "Alice", status: "active" }, error: null })),
        }; // getProfileById
      }
      if (table === "payments")
        return { select: vi.fn(() => mkChain({ data: { id: "pay-1", user_id: null }, error: null })) };
      if (table === "dues_payments") {
        duesN.n++;
        if (duesN.n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) };
        if (duesN.n === 2) return { update: vi.fn(() => mkChain({ data: [], error: null })) };
        return { insert: vi.fn(() => mkChain({ data: null, error: null })) };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });
    // biome-ignore lint/suspicious/noExplicitAny: null field test
    const p = makeTicketPayload({ first_name: null as any, last_name: null as any });
    const res = await processGivebutterTicket(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
    expect(healUpdate).toHaveBeenCalledWith(expect.objectContaining({ first_name: undefined, last_name: undefined }));
  });

  it("generateLink returns no action_link: logError with generated Error (branch 34)", async () => {
    buildNewUserCMFTMock({ generateLink: vi.fn().mockResolvedValue({ data: { properties: {} }, error: null }) });
    const { logError } = await import("@/lib/errors/logger");
    const p = makeTicketPayload({ email: "nolink@test.com" });
    await expect(processGivebutterTicket(p, JSON.stringify(p))).rejects.toThrow(
      "Failed to generate magic link for nolink@test.com",
    );
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      expect.objectContaining({ message: "generateLink returned no action_link" }),
      expect.objectContaining({ action: "createMemberFromTicket.generateLink" }),
    );
  });

  it("firstName falls back to name.split()[0] when first_name is empty (branch 35 side 1)", async () => {
    buildNewUserCMFTMock();
    // biome-ignore lint/suspicious/noExplicitAny: empty string field
    const p = makeTicketPayload({ first_name: "" as any, name: "Bob Smith" });
    const res = await processGivebutterTicket(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
    expect(sendEmail).toHaveBeenCalled();
  });

  it("firstName falls back to 'there' when first_name and name are both empty (branch 35 side 2)", async () => {
    buildNewUserCMFTMock();
    // biome-ignore lint/suspicious/noExplicitAny: empty string field
    const p = makeTicketPayload({ first_name: "" as any, name: "" });
    const res = await processGivebutterTicket(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
    expect(sendEmail).toHaveBeenCalled();
  });

  it("emailResult.error ?? right side when success=false has no error field (branch 37)", async () => {
    vi.mocked(sendEmail).mockResolvedValueOnce({ success: false });
    buildNewUserCMFTMock();
    const { logError } = await import("@/lib/errors/logger");
    const p = makeTicketPayload({ email: "soft@test.com" });
    const res = await processGivebutterTicket(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true }); // soft failure
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      expect.objectContaining({ message: "sendEmail returned success=false" }),
      expect.objectContaining({ action: "createMemberFromTicket.sendEmail" }),
    );
  });

  it("throws when getProfileById returns null after creation (branch 39)", async () => {
    const profilesN = { n: 0 };
    mockSupabase.auth = {
      admin: {
        createUser: vi.fn().mockResolvedValue({ data: { user: { id: CMF_NEW_ID } }, error: null }),
        deleteUser: vi.fn().mockResolvedValue({ error: null }),
        generateLink: vi.fn().mockResolvedValue({ data: { properties: { action_link: CMF_MAGIC } }, error: null }),
      },
    };
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs")
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      if (table === "profiles") {
        profilesN.n++;
        const n = profilesN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: null, error: null })) }; // attendee not found
        if (n === 2) return { update: vi.fn(() => mkChain({ data: null, error: null })) }; // profile update
        return { select: vi.fn(() => mkChain({ data: null, error: null })) }; // getProfileById → null
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });
    const p = makeTicketPayload({ email: "ghost@test.com" });
    await expect(processGivebutterTicket(p, JSON.stringify(p))).rejects.toThrow(
      "Profile not found after creation for ghost@test.com",
    );
  });
});

// ==========================================================================
// BRANCH COVERAGE BATCH 3: processGivebutterTicket — dues_payments error branches
// ==========================================================================

describe("branch coverage — processGivebutterTicket dues_payments error branches", () => {
  beforeEach(() => vi.clearAllMocks());

  function buildTicketDuesMock(
    opts: {
      existingByTicket?: { id: string }[];
      claimResult?: { id: string }[];
      claimErr?: { message: string } | null;
      insertDuesErr?: { message: string } | null;
      updateTicketErr?: { message: string } | null;
      noLogId?: boolean;
      paymentUserId?: string;
    } = {},
  ) {
    const {
      existingByTicket = [],
      claimResult = [],
      claimErr = null,
      insertDuesErr = null,
      updateTicketErr = null,
      noLogId = false,
      paymentUserId = PAYER.id,
    } = opts;
    const duesN = { n: 0 };
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs")
        return {
          insert: vi.fn(() => mkChain({ data: noLogId ? null : { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
          upsert: vi.fn(() => mkChain({ data: noLogId ? null : { id: "wh-1" }, error: null })),
        };
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      if (table === "payments")
        return { select: vi.fn(() => mkChain({ data: { id: "pay-1", user_id: paymentUserId }, error: null })) };
      if (table === "dues_payments") {
        duesN.n++;
        const n = duesN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: existingByTicket, error: null })) };
        if (n === 2 && existingByTicket.length > 0)
          return { update: vi.fn(() => mkChain({ data: null, error: updateTicketErr })) };
        if (n === 2 && existingByTicket.length === 0)
          return { update: vi.fn(() => mkChain({ data: claimResult, error: claimErr })) };
        return { insert: vi.fn(() => mkChain({ data: null, error: insertDuesErr })) };
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });
  }

  it("throws when update of existing dues_payment fails (branch 54)", async () => {
    buildTicketDuesMock({ existingByTicket: [{ id: "dp-exist" }], updateTicketErr: { message: "update fail" } });
    const p = makeTicketPayload();
    await expect(processGivebutterTicket(p, JSON.stringify(p))).rejects.toThrow(
      "Failed to update dues_payment attendee: update fail",
    );
  });

  it("fresh insert gets paid_by_user_id when payer differs from attendee (branch 55)", async () => {
    const capturedInsert = vi.fn(() => mkChain({ data: null, error: null }));
    const duesN = { n: 0 };
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs")
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
      if (table === "payments")
        return { select: vi.fn(() => mkChain({ data: { id: "pay-1", user_id: "other-payer-id" }, error: null })) };
      if (table === "dues_payments") {
        duesN.n++;
        if (duesN.n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) };
        if (duesN.n === 2) return { update: vi.fn(() => mkChain({ data: [], error: null })) }; // claim → empty
        return { insert: capturedInsert }; // fresh insert
      }
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        insert: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });
    const p = makeTicketPayload();
    await processGivebutterTicket(p, JSON.stringify(p));
    expect(capturedInsert).toHaveBeenCalledWith(expect.objectContaining({ paid_by_user_id: "other-payer-id" }));
  });

  it("throws when dues_payment claim fails (branch 56)", async () => {
    buildTicketDuesMock({ claimErr: { message: "claim fail" } });
    const p = makeTicketPayload();
    await expect(processGivebutterTicket(p, JSON.stringify(p))).rejects.toThrow(
      "Failed to claim unlinked dues_payment: claim fail",
    );
  });

  it("throws when fresh dues_payment insert fails (branch 59)", async () => {
    buildTicketDuesMock({ claimResult: [], insertDuesErr: { message: "insert fail" } });
    const p = makeTicketPayload();
    await expect(processGivebutterTicket(p, JSON.stringify(p))).rejects.toThrow(
      "Failed to insert dues_payment: insert fail",
    );
  });

  it("succeeds without logId update when logId is undefined (branch 60)", async () => {
    buildTicketDuesMock({ noLogId: true });
    const p = makeTicketPayload();
    const res = await processGivebutterTicket(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
    const logCalls = (mockSupabase.from as FromMock).mock.calls.filter(([t]: [string]) => t === "webhook_logs");
    expect(logCalls).toHaveLength(1); // only insert, no update
  });

  it("skips webhook_log update in catch when logId is undefined (branch 61)", async () => {
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs")
        return {
          insert: vi.fn(() => mkChain({ data: null, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      if (table === "profiles")
        return { select: vi.fn(() => mkChain({ data: null, error: { message: "db fail", code: "500" } })) };
      return {
        select: vi.fn(() => mkChain({ data: null, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    });
    const p = makeTicketPayload();
    await expect(processGivebutterTicket(p, JSON.stringify(p))).rejects.toThrow();
    const logCalls = (mockSupabase.from as FromMock).mock.calls.filter(([t]: [string]) => t === "webhook_logs");
    expect(logCalls).toHaveLength(1); // only insert, no update (logId undefined)
  });

  it("uses 'Unknown error' when non-Error thrown in catch (branch 62)", async () => {
    const webhookLogUpdate = vi.fn(() => mkChain({ data: null, error: null }));
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs")
        return { insert: vi.fn(() => mkChain({ data: { id: "wh-catch" }, error: null })), update: webhookLogUpdate };
      throw "non-error-string"; // string throw hits instanceof Error false branch
    });
    const p = makeTicketPayload();
    await expect(processGivebutterTicket(p, JSON.stringify(p))).rejects.toBe("non-error-string");
    expect(webhookLogUpdate).toHaveBeenCalledWith(expect.objectContaining({ error_message: "Unknown error" }));
  });
});

// ==========================================================================
// BRANCH COVERAGE BATCH 4: processGivebutterPayment — refund no-existing-payment + normal flow
// ==========================================================================

describe("branch coverage — processGivebutterPayment refund no-existing path", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses new Date() when transaction.refunded_at is null (branch 68)", async () => {
    buildRefundMock({ existingPayment: null });
    const p = makeRefundPayload({
      transactions: [
        {
          id: "txn-refund-1",
          amount: 200,
          line_items: [],
          refunded: true,
          refunded_at: null, // null → right side of || fires
          captured: true,
          captured_at: "2026-01-15T00:00:00Z",
          fee: 0,
          payout: 200,
          donated: 0,
          fee_covered: false,
          is_recurring: false,
        },
      ],
    });
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true, refund: true });
  });

  it("skips webhook_log update when logId is undefined in no-existing-payment refund path (branch 70)", async () => {
    // Make webhook_logs insert return no id → logId=undefined
    buildRefundMock({ existingPayment: null });
    // Override webhook_logs to return no id
    const origImpl = (mockSupabase.from as FromMock).getMockImplementation()!;
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs")
        return {
          insert: vi.fn(() => mkChain({ data: null, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
      return origImpl(table);
    });
    const p = makeRefundPayload();
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true, refund: true });
    const logCalls = (mockSupabase.from as FromMock).mock.calls.filter(([t]: [string]) => t === "webhook_logs");
    expect(logCalls).toHaveLength(1); // only insert, no update
  });
});

// ==========================================================================
// BRANCH COVERAGE BATCH 5: processGivebutterPayment — normal flow error branches
// ==========================================================================

// Build a configurable normal-payment mock
function buildNPErrorMock(
  opts: {
    noLogId?: boolean;
    discount?: number;
    existingDues?: object[];
    duesUpdateErr?: { message: string } | null;
    insertDuesErr?: { message: string } | null;
    allDues?: object[] | null;
    backfillDue?: { id: string; user_id: string } | null;
    backfillErr?: { message: string } | null;
    allDuesRows?: object[] | null;
    scholarship?: object | null;
    scholarshipUpdateErr?: { message: string } | null;
    deactivateErr?: { message: string } | null;
    codeRow?: { current_uses: number | null } | null;
    incrementErr?: { message: string } | null;
    upsertAppliedErr?: { message: string } | null;
    rentalId?: string;
    rentalErr?: { message: string } | null;
    recipientActivation?: object | null;
    recipientSideEffects?: object | null;
  } = {},
) {
  const {
    noLogId = false,
    discount: _discount = 0,
    existingDues = [],
    duesUpdateErr = null,
    insertDuesErr = null,
    allDues = [],
    backfillDue = null,
    backfillErr = null,
    allDuesRows = [{ user_id: PAYER.id }],
    scholarship = null,
    scholarshipUpdateErr = null,
    deactivateErr = null,
    codeRow = undefined,
    incrementErr = null,
    upsertAppliedErr = null,
    rentalErr = null,
    recipientActivation = { id: PAYER.id, status: "active" },
    recipientSideEffects = { id: PAYER.id, name: "Alice", email: PAYER.email },
  } = opts;

  const duesN = { n: 0 };
  const profilesN = { n: 0 };
  const discN = { n: 0 };
  const allDuesData = backfillDue ? [backfillDue] : (allDues ?? null);

  mockSupabase.from = vi.fn((table: string) => {
    switch (table) {
      case "webhook_logs":
        return {
          insert: vi.fn(() => mkChain({ data: noLogId ? null : { id: "wh-1" }, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
          upsert: vi.fn(() => mkChain({ data: noLogId ? null : { id: "wh-1" }, error: null })),
        };
      case "profiles": {
        profilesN.n++;
        const n = profilesN.n;
        if (n === 1)
          return {
            select: vi.fn(() =>
              mkChain({
                data: { id: PAYER.id, name: PAYER.name, email: PAYER.email, status: PAYER.status },
                error: null,
              }),
            ),
          };
        if (n === 2) return { select: vi.fn(() => mkChain({ data: recipientActivation, error: null })) };
        return { select: vi.fn(() => mkChain({ data: recipientSideEffects, error: null })) };
      }
      case "payments":
        return { upsert: vi.fn(() => mkChain({ data: { id: "pay-1" }, error: null })) };
      case "dues_payments": {
        duesN.n++;
        const n = duesN.n;
        if (n === 1) return { select: vi.fn(() => mkChain({ data: existingDues, error: null })) };
        if (n === 2 && existingDues.length > 0)
          return { update: vi.fn(() => mkChain({ data: null, error: duesUpdateErr })) };
        if (n === 2 && existingDues.length === 0)
          return { insert: vi.fn(() => mkChain({ data: null, error: insertDuesErr })) };
        if (n === 3) return { select: vi.fn(() => mkChain({ data: allDuesData, error: null })) }; // allDuesForPayment
        if (n === 4 && backfillDue) return { update: vi.fn(() => mkChain({ data: null, error: backfillErr })) }; // backfill
        return { select: vi.fn(() => mkChain({ data: allDuesRows, error: null })) }; // allDuesPaymentRows
      }
      case "scholarships":
        return {
          select: vi.fn(() => mkChain({ data: scholarship, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: scholarshipUpdateErr })),
        };
      case "givebutter_active_tier":
        return { select: vi.fn(() => mkChain({ data: { campaign_id: 999 }, error: null })) };
      case "discount_codes": {
        discN.n++;
        const n = discN.n;
        if (n === 1) return { update: vi.fn(() => mkChain({ data: null, error: deactivateErr })) };
        if (n === 2) return { select: vi.fn(() => mkChain({ data: codeRow ?? null, error: null })) };
        return { update: vi.fn(() => mkChain({ data: null, error: incrementErr })) };
      }
      case "discounts_applied":
        return { upsert: vi.fn(() => mkChain({ data: null, error: upsertAppliedErr })) };
      case "bike_rentals":
        return { update: vi.fn(() => mkChain({ data: null, error: rentalErr })) };
      default:
        return {
          select: vi.fn(() => mkChain({ data: null, error: null })),
          insert: vi.fn(() => mkChain({ data: null, error: null })),
          update: vi.fn(() => mkChain({ data: null, error: null })),
        };
    }
  });
}

function makeDiscountPayload(discountAmount: number) {
  return makeTransactionPayload({
    transactions: [
      {
        id: "txn-123",
        amount: 150,
        line_items: [
          {
            type: "ticket",
            description: "Base Dues 2026",
            price: 200,
            discount: discountAmount,
            total: 200 - discountAmount,
            quantity: 1,
          },
        ],
        refunded: false,
        refunded_at: null,
        captured: true,
        captured_at: "2026-01-15T00:00:00Z",
        fee: 0,
        payout: 150,
        donated: 0,
        fee_covered: false,
        is_recurring: false,
      },
    ],
  });
}

describe("branch coverage — processGivebutterPayment normal flow error branches", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getMemberDuesStatus).mockResolvedValue({ data: PAID_DUES_STATUS, error: null, wasMissing: false });
  });

  it("uses empty line_items when transactions array is empty (branch 73 ?? side)", async () => {
    // transaction = transactions[0] = undefined → transaction?.line_items ?? [] fires
    buildNPErrorMock({ allDues: [], allDuesRows: [{ user_id: PAYER.id }] });
    // Override dues_payments: with no line items, first dues call is allDuesForPayment
    const duesN = { n: 0 };
    const origImpl = (mockSupabase.from as FromMock).getMockImplementation()!;
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "dues_payments") {
        duesN.n++;
        if (duesN.n === 1) return { select: vi.fn(() => mkChain({ data: [], error: null })) }; // allDuesForPayment
        return { select: vi.fn(() => mkChain({ data: [{ user_id: PAYER.id }], error: null })) }; // allDuesPaymentRows
      }
      return origImpl(table);
    });
    const p = makeTransactionPayload({ transactions: [] });
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
  });

  it("throws when existing dues_payment update fails (branch 78)", async () => {
    buildNPErrorMock({ existingDues: [{ id: "dp-1" }], duesUpdateErr: { message: "update dues fail" } });
    const p = makeTransactionPayload();
    await expect(processGivebutterPayment(p, JSON.stringify(p))).rejects.toThrow(
      "Failed to update dues_payment: update dues fail",
    );
  });

  it("throws when new dues_payment insert fails (branch 80)", async () => {
    buildNPErrorMock({ insertDuesErr: { message: "insert dues fail" } });
    const p = makeTransactionPayload();
    await expect(processGivebutterPayment(p, JSON.stringify(p))).rejects.toThrow(
      "Failed to insert dues_payment: insert dues fail",
    );
  });

  it("skips backfill when allDuesForPayment is null (branch 81 ?? side)", async () => {
    buildNPErrorMock({ allDues: null }); // null → allDuesData is null → if(allDuesForPayment) false
    const p = makeTransactionPayload();
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
  });

  it("throws when backfill update fails (branch 83)", async () => {
    buildNPErrorMock({
      backfillDue: { id: "dp-2", user_id: "other-attendee" },
      backfillErr: { message: "backfill fail" },
    });
    const p = makeTransactionPayload();
    await expect(processGivebutterPayment(p, JSON.stringify(p))).rejects.toThrow(
      "Failed to backfill paid_by_user_id: backfill fail",
    );
  });

  it("skips scholarship path when no scholarship found but discount > 0 (branch 86 false side)", async () => {
    buildNPErrorMock({ scholarship: null }); // no scholarship
    const p = makeDiscountPayload(50);
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
  });

  it("throws when scholarship snapshot update fails", async () => {
    buildNPErrorMock({
      scholarship: { id: "sch-1", givebutter_discount_code_id: 123, discount_amount: 50, status: "assigned" },
      scholarshipUpdateErr: { message: "sch update fail" },
    });
    const p = makeDiscountPayload(50);
    await expect(processGivebutterPayment(p, JSON.stringify(p))).rejects.toThrow("Failed to mark scholarship used");
  });

  it("does not touch legacy discount_codes when Givebutter verification succeeds", async () => {
    buildNPErrorMock({
      scholarship: { id: "sch-1", givebutter_discount_code_id: 123 },
      deactivateErr: { message: "deactivate fail" },
    });
    const p = makeDiscountPayload(50);
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
    expect(fromTables()).not.toContain("discount_codes");
  });

  it("skips increment when codeRow is null (branch 90 false side)", async () => {
    buildNPErrorMock({ scholarship: { id: "sch-1", givebutter_discount_code_id: 123 }, codeRow: null });
    const p = makeDiscountPayload(50);
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
  });

  it("uses 0 when current_uses is null (branch 91 ?? side)", async () => {
    buildNPErrorMock({
      scholarship: { id: "sch-1", givebutter_discount_code_id: 123 },
      codeRow: { current_uses: null },
    });
    const p = makeDiscountPayload(50);
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
  });

  it("does not increment legacy discount_codes when Givebutter verification succeeds", async () => {
    buildNPErrorMock({
      scholarship: { id: "sch-1", givebutter_discount_code_id: 123 },
      codeRow: { current_uses: 3 },
      incrementErr: { message: "increment fail" },
    });
    const p = makeDiscountPayload(50);
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
    expect(fromTables()).not.toContain("discount_codes");
  });

  it("does not upsert legacy discounts_applied when Givebutter verification succeeds", async () => {
    buildNPErrorMock({
      scholarship: { id: "sch-1", givebutter_discount_code_id: 123 },
      codeRow: { current_uses: 1 },
      upsertAppliedErr: { message: "upsert fail" },
    });
    const p = makeDiscountPayload(50);
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
    expect(fromTables()).not.toContain("discounts_applied");
  });

  it("throws when bike_rental update fails (branch 96)", async () => {
    buildNPErrorMock({ rentalErr: { message: "rental fail" } });
    const p = makeTransactionPayload({ custom_rental_id: "rental-123" });
    await expect(processGivebutterPayment(p, JSON.stringify(p))).rejects.toThrow(
      "Failed to update bike rental: rental fail",
    );
  });

  it("uses empty array when allDuesPaymentRows is null (branch 97 ?? side)", async () => {
    buildNPErrorMock({ allDuesRows: null }); // null → ?? [] fires → just payer.id
    const p = makeTransactionPayload();
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
  });

  it("continues when recipient profile is null in activation loop (branch 99)", async () => {
    buildNPErrorMock({ recipientActivation: null }); // null → continue
    const p = makeTransactionPayload();
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
  });

  it("skips webhook_log update when logId is undefined in payment success (branch 101)", async () => {
    buildNPErrorMock({ noLogId: true });
    const p = makeTransactionPayload();
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
    const logCalls = (mockSupabase.from as FromMock).mock.calls.filter(([t]: [string]) => t === "webhook_logs");
    expect(logCalls).toHaveLength(1); // only insert
  });

  it("uses 'there' as firstName when recipient name is null in side effects (branch 106)", async () => {
    buildNPErrorMock({ recipientSideEffects: { id: PAYER.id, name: null, email: PAYER.email } });
    const p = makeTransactionPayload();
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true });
    // sendEmail called — firstName = "there" since name is null
    expect(sendEmail).toHaveBeenCalled();
  });
});

// ==========================================================================
// BRANCH COVERAGE BATCH 6: processGivebutterPayment catch + processRefund error branches
// ==========================================================================

// Build processRefund mock (called from processGivebutterPayment when refund=true, existingPayment found)
function buildPRMock(
  opts: {
    noLogId?: boolean;
    paymentStatus?: string;
    refundClaimErr?: { message: string } | null;
    refundedDues?: { user_id: string; dues_type: string }[] | null;
    refundDuesErr?: { message: string } | null;
    linkedRentals?: { id: string; status: string }[];
    rentalRevertErr?: { message: string } | null;
    usedScholarship?: { id: string; givebutter_discount_code_id: number | null } | null;
    revertScholarshipErr?: { message: string } | null;
  } = {},
) {
  const {
    noLogId = false,
    paymentStatus = "succeeded",
    refundClaimErr = null,
    refundedDues = [{ user_id: PAYER.id, dues_type: "base_dues" }],
    refundDuesErr = null,
    linkedRentals = [],
    rentalRevertErr = null,
    usedScholarship = null,
    revertScholarshipErr = null,
  } = opts;
  const paymentsN = { n: 0 };
  mockSupabase.from = vi.fn((table: string) => {
    if (table === "webhook_logs")
      return {
        insert: vi.fn(() => mkChain({ data: noLogId ? null : { id: "wh-pr" }, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: null })),
      };
    if (table === "payments") {
      paymentsN.n++;
      const n = paymentsN.n;
      if (n === 1) return { select: vi.fn(() => mkChain({ data: { id: "pay-1" }, error: null })) };
      const claimed = ["succeeded", "pending"].includes(paymentStatus) ? [{ id: "pay-1" }] : [];
      return {
        update: vi.fn(() => mkChain({ data: claimed, error: refundClaimErr })),
        select: vi.fn(() => mkChain({ data: claimed, error: refundClaimErr })),
      };
    }
    if (table === "profiles") return { select: vi.fn(() => mkChain({ data: PAYER, error: null })) };
    if (table === "dues_payments")
      return { update: vi.fn(() => mkChain({ data: refundedDues, error: refundDuesErr })) };
    if (table === "bike_rentals")
      return {
        select: vi.fn(() => mkChain({ data: linkedRentals, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: rentalRevertErr })),
      };
    if (table === "scholarships")
      return {
        select: vi.fn(() => mkChain({ data: usedScholarship, error: null })),
        update: vi.fn(() => mkChain({ data: null, error: revertScholarshipErr })),
      };
    return {
      select: vi.fn(() => mkChain({ data: null, error: null })),
      update: vi.fn(() => mkChain({ data: null, error: null })),
    };
  });
}

describe("branch coverage — processGivebutterPayment catch + processRefund error branches", () => {
  beforeEach(() => vi.clearAllMocks());

  it("skips webhook_log update in processRefund already-refunded path when logId is undefined (branch 111)", async () => {
    buildPRMock({ noLogId: true, paymentStatus: "refunded" });
    const p = makeRefundPayload();
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true, refund: true, skipped: true });
    const logCalls = (mockSupabase.from as FromMock).mock.calls.filter(([t]: [string]) => t === "webhook_logs");
    expect(logCalls).toHaveLength(1); // only insert
  });

  it("uses 'Unknown error' when non-Error thrown in processGivebutterPayment catch (branch 112)", async () => {
    const webhookLogUpdate = vi.fn(() => mkChain({ data: null, error: null }));
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs")
        return {
          insert: vi.fn(() => mkChain({ data: { id: "wh-pay-catch" }, error: null })),
          update: webhookLogUpdate,
        };
      throw "non-error-from-payment"; // non-Error thrown inside try block
    });
    const p = makeTransactionPayload();
    await expect(processGivebutterPayment(p, JSON.stringify(p))).rejects.toBe("non-error-from-payment");
    expect(webhookLogUpdate).toHaveBeenCalledWith(expect.objectContaining({ error_message: "Unknown error" }));
  });

  it("skips final webhook_log update in processRefund when logId is undefined (branch 114)", async () => {
    buildPRMock({ noLogId: true });
    const p = makeRefundPayload();
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true, refund: true });
    const logCalls = (mockSupabase.from as FromMock).mock.calls.filter(([t]: [string]) => t === "webhook_logs");
    expect(logCalls).toHaveLength(1); // only insert
  });

  it("uses new Date() when transaction.refunded_at is null in processRefund (branch 115)", async () => {
    buildPRMock();
    const p = makeRefundPayload({
      transactions: [
        {
          id: "txn-refund-1",
          amount: 200,
          line_items: [],
          refunded: true,
          refunded_at: null,
          captured: true,
          captured_at: "2026-01-15T00:00:00Z",
          fee: 0,
          payout: 200,
          donated: 0,
          fee_covered: false,
          is_recurring: false,
        },
      ],
    });
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true, refund: true });
  });

  it("throws when payment refund claim fails", async () => {
    buildPRMock({ refundClaimErr: { message: "payment refund fail" } });
    const p = makeRefundPayload();
    await expect(processGivebutterPayment(p, JSON.stringify(p))).rejects.toThrow(
      "Failed to claim refund on payment pay-1: payment refund fail",
    );
  });

  it("throws when dues_payments update to refunded fails (branch 117)", async () => {
    buildPRMock({ refundDuesErr: { message: "dues refund fail" } });
    const p = makeRefundPayload();
    await expect(processGivebutterPayment(p, JSON.stringify(p))).rejects.toThrow(
      "Failed to mark dues_payments as refunded: dues refund fail",
    );
  });

  it("throws when bike_rental revert update fails (branch 120)", async () => {
    buildPRMock({
      linkedRentals: [{ id: "rental-1", status: "reserved" }],
      rentalRevertErr: { message: "rental revert fail" },
    });
    const p = makeRefundPayload();
    await expect(processGivebutterPayment(p, JSON.stringify(p))).rejects.toThrow(
      "Failed to revert bike rental: rental revert fail",
    );
  });

  it("does not touch legacy discount_codes when scholarship is reverted", async () => {
    buildPRMock({ usedScholarship: { id: "sch-1", givebutter_discount_code_id: null } });
    const p = makeRefundPayload();
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true, refund: true });
    const discCalls = (mockSupabase.from as FromMock).mock.calls.filter(([t]: [string]) => t === "discount_codes");
    expect(discCalls).toHaveLength(0); // no discount_codes calls
  });

  it("uses empty array when refundedDues is null for affectedUserIds (branches 125 and 127)", async () => {
    buildPRMock({ refundedDues: null }); // null → refundedDues ?? [] fires twice
    const p = makeRefundPayload();
    const res = await processGivebutterPayment(p, JSON.stringify(p));
    expect(res).toMatchObject({ success: true, refund: true });
    // payer is still identified even with null refundedDues
    expect(identifyFromDb).toHaveBeenCalledWith(PAYER.id);
  });

  // Branch: line 858 `if (logId)` false side — outer catch fires but logId is undefined
  it("skips webhook_log update in outer catch when logId is undefined (line 858 false branch)", async () => {
    const updateFn = vi.fn(() => mkChain({ data: null, error: null }));
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "webhook_logs")
        return {
          insert: vi.fn(() => mkChain({ data: null, error: null })), // no id → logId=undefined
          update: updateFn,
        };
      throw new Error("inner-error-no-logid");
    });
    const p = makeTransactionPayload();
    await expect(processGivebutterPayment(p, JSON.stringify(p))).rejects.toThrow("inner-error-no-logid");
    // update should NOT have been called since logId is undefined
    expect(updateFn).not.toHaveBeenCalled();
  });
});
