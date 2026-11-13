import { isValidElement, type ReactElement, type ReactNode } from "react";

import { ApiClientError } from "@playaos/api-client";
import { MemberDuesSummary } from "@playaos/ui-kit";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockCreateClient, mockGetMemberDuesStatus, overview } = vi.hoisted(() => ({
  mockCreateClient: vi.fn(),
  mockGetMemberDuesStatus: vi.fn(),
  overview: vi.fn(),
}));

const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backendFlag.backend }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: async () => ({ kind: "none" }) }));

vi.mock("next/navigation", () => ({ redirect: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => mockCreateClient() }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/payments/member-dues-status", () => ({
  DEFAULT_MEMBER_DUES_STATUS: {},
  getMemberDuesStatus: (...args: unknown[]) => mockGetMemberDuesStatus(...args),
}));
vi.mock("@/components/payments/donation-button", () => ({ DonationButton: () => null }));

vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: vi.fn(async () => ({ domains: { memberPayments: { getOverviewData: overview } } })),
}));

import { DonationButton } from "@/components/payments/donation-button";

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
    mockGetMemberDuesStatus.mockResolvedValue({
      data: { has_paid_base_dues: true, has_paid_rv_dues: false, owns_rv_shelter: false, total_paid: 125 },
      error: null,
    });
  });

  afterEach(() => {
    backendFlag.backend = "legacy";
    vi.unstubAllEnvs();
  });

  it("legacy: reads dues from the legacy database and passes backend to the donation widget", async () => {
    const page = await MemberPaymentsPage();

    expect(mockGetMemberDuesStatus).toHaveBeenCalledWith(expect.anything(), "user-1");
    expect(
      findElement(findElement(page, MemberDuesSummary)?.props.footer as ReactNode, DonationButton)?.props,
    ).toMatchObject({ widgetId: "donate-1", backend: "legacy" });
  });

  it("playaos: renders own payment data locally without a portal redirect or legacy reads", async () => {
    backendFlag.backend = "playaos";
    overview.mockResolvedValue({
      year: 2027,
      duesStatus: { hasPaidBaseDues: true, hasPaidRvDues: false, ownsRvShelter: true, rvAmperage: 30, totalPaid: 125 },
      payments: [{ id: "payment", amount: 125, paymentMethod: "card", paymentStatus: null, paymentDate: null }],
      donationWidgetId: "donate-api",
    });
    const page = await MemberPaymentsPage();
    expect(overview).toHaveBeenCalledOnce();
    expect((findElement(page, MemberDuesSummary)?.props.data as { history: unknown }).history).toEqual([
      { id: "payment", amount: 125, paymentMethod: "card", paymentStatus: null, paymentDate: null },
    ]);
    expect(findElement(page, MemberDuesSummary)?.props.footer).toBeUndefined();
    expect(findElement(page, MemberDuesSummary)?.props.data).toMatchObject({ year: 2027 });
    render(page);
    expect(screen.getByRole("link", { name: "Pay RV Fee" })).toHaveAttribute("href", "/member/pay-rv-fees");
    expect(screen.queryByRole("link", { name: "Pay camp investment" })).not.toBeInTheDocument();
    expect(screen.queryByText("completed")).not.toBeInTheDocument();
    expect(screen.getByText("Status unavailable")).toBeInTheDocument();
    expect(screen.getByText("Unknown date")).toBeInTheDocument();
    expect(mockCreateClient).not.toHaveBeenCalled();
    expect(mockGetMemberDuesStatus).not.toHaveBeenCalled();
  });
  it("surfaces a failed PlayaOS payment read instead of returning a false empty history", async () => {
    backendFlag.backend = "playaos";
    overview.mockRejectedValue(new Error("Payment read unavailable"));
    await expect(MemberPaymentsPage()).rejects.toThrow("Payment read unavailable");
    expect(mockCreateClient).not.toHaveBeenCalled();
  });

  it("renders typed payment unavailability without unpaid actions or invented zero history", async () => {
    backendFlag.backend = "playaos";
    overview.mockRejectedValue(
      new ApiClientError(503, "PAYMENT_UNAVAILABLE", "Camp payment configuration is unavailable"),
    );
    render(await MemberPaymentsPage());
    expect(screen.getByRole("heading", { name: "Payments" })).toBeInTheDocument();
    expect(screen.getByText("Payment information is unavailable. Please try again later.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Pay/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/\$0/)).not.toBeInTheDocument();
    expect(screen.queryByText("No payments recorded yet.")).not.toBeInTheDocument();
    expect(screen.queryByText("Unpaid")).not.toBeInTheDocument();
    expect(mockCreateClient).not.toHaveBeenCalled();
  });
});
