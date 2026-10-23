import { isValidElement, type ReactElement, type ReactNode } from "react";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCreateClient, mockGetMemberDuesStatus, overview } = vi.hoisted(() => ({
  mockCreateClient: vi.fn(),
  mockGetMemberDuesStatus: vi.fn(),
  overview: vi.fn(),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => mockCreateClient() }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/payments/member-dues-status", () => ({
  DEFAULT_MEMBER_DUES_STATUS: {},
  getMemberDuesStatus: (...args: unknown[]) => mockGetMemberDuesStatus(...args),
}));
vi.mock("@/components/payments/payment-history", () => ({ PaymentHistory: () => null }));
vi.mock("@/components/payments/donation-button", () => ({ DonationButton: () => null }));

vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: vi.fn(async () => ({ domains: { memberPayments: { getOverview: overview } } })),
}));

import { DonationButton } from "@/components/payments/donation-button";
import { PaymentHistory } from "@/components/payments/payment-history";

import MemberPaymentsPage from "./page";

function legacyClient() {
  const chain = {
    select: () => chain,
    eq: () => chain,
    order: () => Promise.resolve({ data: [] }),
    maybeSingle: () => Promise.resolve({ data: { widget_id: "donate-1" }, error: null }),
  };
  return {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: "user-1" } } }) },
    from: () => chain,
  };
}

function findElement(node: ReactNode, type: unknown): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, type);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement<{ children?: ReactNode }>(node)) return null;
  if (node.type === type) return node as ReactElement<Record<string, unknown>>;
  return findElement(node.props.children, type);
}

describe("MemberPaymentsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateClient.mockResolvedValue(legacyClient());
    mockGetMemberDuesStatus.mockResolvedValue({ data: { has_paid_base_dues: true }, error: null });
  });

  afterEach(() => {
    backendFlag.backend = "legacy";
    vi.unstubAllEnvs();
  });

  it("legacy: reads dues from the legacy database and passes backend to the donation widget", async () => {
    const page = await MemberPaymentsPage();

    expect(mockGetMemberDuesStatus).toHaveBeenCalledWith(expect.anything(), "user-1");
    expect(findElement(page, DonationButton)?.props).toMatchObject({ widgetId: "donate-1", backend: "legacy" });
  });

  it("playaos: renders own payment data locally without a portal redirect or legacy reads", async () => {
    backendFlag.backend = "playaos";
    overview.mockResolvedValue({
      duesStatus: { has_paid_base_dues: true, total_paid: 125 },
      payments: [
        { id: "payment", amount: 125, payment_method: "card", payment_status: "succeeded", payment_date: "2026-08-01" },
      ],
      donationWidgetId: "donate-api",
    });
    const page = await MemberPaymentsPage();
    expect(overview).toHaveBeenCalledOnce();
    expect(findElement(page, PaymentHistory)?.props.payments).toEqual([
      { id: "payment", amount: 125, payment_method: "card", payment_status: "succeeded", payment_date: "2026-08-01" },
    ]);
    expect(findElement(page, DonationButton)).toBeNull();
    expect(mockCreateClient).not.toHaveBeenCalled();
    expect(mockGetMemberDuesStatus).not.toHaveBeenCalled();
  });
  it("surfaces a failed PlayaOS payment read instead of returning a false empty history", async () => {
    backendFlag.backend = "playaos";
    overview.mockRejectedValue(new Error("Payment read unavailable"));
    await expect(MemberPaymentsPage()).rejects.toThrow("Payment read unavailable");
    expect(mockCreateClient).not.toHaveBeenCalled();
  });
});
