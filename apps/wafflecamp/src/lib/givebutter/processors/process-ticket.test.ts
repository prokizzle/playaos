import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { sendEmail } from "@/lib/email/client";
import type { GivebutterTicketPayload } from "@/lib/webhooks/givebutter";

import { processGivebutterTicket } from "./process-ticket";
import type { ProcessorDeps } from "./types";

vi.mock("@/lib/analytics", () => ({
  EVENTS: { TICKET_CREATED: "Ticket Created" },
  track: vi.fn(),
}));

vi.mock("@/lib/email/templates/ticket-invite", () => ({
  TicketInviteEmail: vi.fn(() => "mock-ticket-invite-email"),
}));

vi.mock("@/lib/email/client", () => ({
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock("@/lib/payments/activate-if-paid", () => ({
  activateIfPaid: vi.fn().mockResolvedValue(false),
}));

interface MockChainResult {
  data: unknown;
  error: { message: string; code?: string } | null;
}

const NEW_USER_ID = "new-user-id";
const MAGIC_LINK = "https://wafflecamp.com/auth?token=abc123";
const NEW_PROFILE = { id: NEW_USER_ID, name: "Alice Payer", status: "active" };

interface MockChain extends Promise<MockChainResult> {
  eq: Mock<() => MockChain>;
  insert: Mock<() => MockChain>;
  is: Mock<() => MockChain>;
  limit: Mock<() => Promise<MockChainResult>>;
  maybeSingle: Mock<() => Promise<MockChainResult>>;
  select: Mock<() => MockChain>;
  single: Mock<() => Promise<MockChainResult>>;
  update: Mock<() => MockChain>;
}

const makeChain = (result: MockChainResult): MockChain => {
  let chain: MockChain;
  chain = Object.assign(Promise.resolve(result), {
    eq: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    is: vi.fn(() => chain),
    limit: vi.fn(() => Promise.resolve(result)),
    maybeSingle: vi.fn(() => Promise.resolve(result)),
    select: vi.fn(() => chain),
    single: vi.fn(() => Promise.resolve(result)),
    update: vi.fn(() => chain),
  });
  return chain;
};

const makeDeps = (admin: unknown): ProcessorDeps => ({
  admin: admin as ProcessorDeps["admin"],
  client: { getDiscountCode: vi.fn() } as unknown as ProcessorDeps["client"],
  sendEmail,
  sendPush: vi.fn(),
  logInfo: vi.fn(),
  logError: vi.fn(),
  logWarning: vi.fn(),
});

const makeTicketPayload = (): GivebutterTicketPayload => ({
  event: "ticket.created" as const,
  data: {
    id: "ticket-A",
    name: "Alice Payer",
    email: "nobody@example.com",
    phone: "",
    price: 100,
    title: "Base Dues 2026",
    first_name: "Alice",
    last_name: "Payer",
    created_at: "2026-01-15T00:00:00Z",
    transaction_id: "txn-123",
    description: undefined,
  },
});

describe("processGivebutterTicket", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("creates auth user, updates profile, and sends invite email when attendee is not found", async () => {
    const auth = {
      admin: {
        createUser: vi.fn().mockResolvedValue({ data: { user: { id: NEW_USER_ID } }, error: null }),
        deleteUser: vi.fn().mockResolvedValue({ error: null }),
        generateLink: vi.fn().mockResolvedValue({
          data: { properties: { action_link: MAGIC_LINK } },
          error: null,
        }),
      },
    };

    const profileUpdate = vi.fn(() => makeChain({ data: null, error: null }));
    const webhookLogInsert = vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null }));
    let profilesCount = 0;

    const from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: webhookLogInsert,
          select: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") {
        profilesCount += 1;
        if (profilesCount === 1) {
          return { select: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        if (profilesCount === 2) {
          return { update: profileUpdate };
        }
        return { select: vi.fn(() => makeChain({ data: NEW_PROFILE, error: null })) };
      }
      if (table === "payments") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "pay-1", user_id: NEW_USER_ID }, error: null })),
          select: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      if (table === "dues_payments") {
        return {
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          select: vi.fn(() => makeChain({ data: [], error: null })),
          update: vi.fn(() => makeChain({ data: [], error: null })),
        };
      }
      return {
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        select: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload();
    const rawPayload = JSON.stringify({ id: "activity-ticket-1", ...payload });
    const result = await processGivebutterTicket(makeDeps({ auth, from }), payload, rawPayload);

    expect(result).toMatchObject({ success: true, userId: NEW_USER_ID, category: "base_dues" });
    expect(webhookLogInsert).toHaveBeenCalledWith(
      expect.objectContaining({ givebutter_activity_id: "activity-ticket-1" }),
    );
    expect(auth.admin.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "nobody@example.com",
        email_confirm: true,
        user_metadata: expect.objectContaining({ name: "Alice Payer" }),
      }),
    );
    expect(auth.admin.generateLink).toHaveBeenCalledWith(
      expect.objectContaining({ type: "magiclink", email: "nobody@example.com" }),
    );
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ emailType: "ticket_invite", to: "nobody@example.com" }),
    );
    expect(profileUpdate).toHaveBeenCalledWith(expect.objectContaining({ role: "member", status: "active" }));
  });

  it("attributes the ticket to the payment's existing payer when no profile exists under the ticket email (WAFW-436)", async () => {
    const auth = {
      admin: {
        createUser: vi.fn(),
        deleteUser: vi.fn(),
        generateLink: vi.fn(),
      },
    };

    let profilesCount = 0;
    const duesUpdate = vi.fn(() => makeChain({ data: [{ id: "dp-1" }], error: null }));

    const from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          select: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      if (table === "payments") {
        return {
          select: vi.fn(() => makeChain({ data: { id: "pay-1", user_id: "payer-1" }, error: null })),
          insert: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") {
        profilesCount += 1;
        // 1st call: ticket-email lookup misses. 2nd call: lookup of the payer already
        // attributed to the payment.
        if (profilesCount === 1) {
          return { select: vi.fn(() => makeChain({ data: null, error: null })) };
        }
        return {
          select: vi.fn(() => makeChain({ data: { id: "payer-1", name: "Payer", status: "active" }, error: null })),
        };
      }
      if (table === "dues_payments") {
        return {
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          select: vi.fn(() => makeChain({ data: [], error: null })),
          update: duesUpdate,
        };
      }
      return {
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        select: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload();
    const rawPayload = JSON.stringify({ id: "activity-ticket-2", ...payload });
    const result = await processGivebutterTicket(makeDeps({ auth, from }), payload, rawPayload);

    expect(result).toMatchObject({ success: true, userId: "payer-1" });
    expect(auth.admin.createUser).not.toHaveBeenCalled();
    expect(duesUpdate).toHaveBeenCalledWith(expect.objectContaining({ user_id: "payer-1", paid_by_user_id: null }));
  });

  it("keeps the ticket-email attendee separate from the payer for third-party purchases", async () => {
    const auth = {
      admin: {
        createUser: vi.fn(),
        deleteUser: vi.fn(),
        generateLink: vi.fn(),
      },
    };

    const duesUpdate = vi.fn(() => makeChain({ data: [{ id: "dp-1" }], error: null }));

    const from = vi.fn((table: string) => {
      if (table === "webhook_logs") {
        return {
          insert: vi.fn(() => makeChain({ data: { id: "wh-1" }, error: null })),
          select: vi.fn(() => makeChain({ data: null, error: null })),
          update: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      if (table === "payments") {
        return {
          select: vi.fn(() => makeChain({ data: { id: "pay-1", user_id: "payer-1" }, error: null })),
          insert: vi.fn(() => makeChain({ data: null, error: null })),
        };
      }
      if (table === "profiles") {
        // Ticket-email lookup succeeds immediately — the payer lookup must not run.
        return {
          select: vi.fn(() =>
            makeChain({ data: { id: "attendee-1", name: "Attendee", status: "active" }, error: null }),
          ),
        };
      }
      if (table === "dues_payments") {
        return {
          insert: vi.fn(() => makeChain({ data: null, error: null })),
          select: vi.fn(() => makeChain({ data: [], error: null })),
          update: duesUpdate,
        };
      }
      return {
        insert: vi.fn(() => makeChain({ data: null, error: null })),
        select: vi.fn(() => makeChain({ data: null, error: null })),
        update: vi.fn(() => makeChain({ data: null, error: null })),
      };
    });

    const payload = makeTicketPayload();
    const rawPayload = JSON.stringify({ id: "activity-ticket-3", ...payload });
    const result = await processGivebutterTicket(makeDeps({ auth, from }), payload, rawPayload);

    expect(result).toMatchObject({ success: true, userId: "attendee-1" });
    expect(auth.admin.createUser).not.toHaveBeenCalled();
    expect(duesUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: "attendee-1", paid_by_user_id: "payer-1" }),
    );
  });
});
