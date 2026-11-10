import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NO_SUCCEEDED_PAYMENT_MESSAGE, PAYMENT_LOOKUP_DEGRADED_MESSAGE } from "@/lib/payments/succeeded-payments";
import { renderServerComponent } from "@/test/server-component";

import type { AdminScholarshipsData, ScholarshipWithProfile } from "./page-data";

// ── Hoisted mocks ───────────────────────────────────────────────────────────

const {
  mockHasAdminRole,
  mockRedirect,
  mockRouterRefresh,
  mockLogError,
  mockLoadAdminScholarshipsData,
  mockCreateClient,
} = vi.hoisted(() => {
  return {
    mockHasAdminRole: vi.fn((..._args: unknown[]) => Promise.resolve(true)),
    mockRedirect: vi.fn((_url: string): never => {
      throw new Error("NEXT_REDIRECT");
    }),
    mockRouterRefresh: vi.fn(),
    mockLogError: vi.fn(),
    mockLoadAdminScholarshipsData: vi.fn(),
    mockCreateClient: vi.fn(() => Promise.resolve({})),
  };
});

vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
  useRouter: () => ({ refresh: mockRouterRefresh }),
}));
vi.mock("@/lib/auth/roles", () => ({ hasAdminRole: (...args: unknown[]) => mockHasAdminRole(...args) }));
vi.mock("@/lib/errors/logger", () => ({ logError: (...args: unknown[]) => mockLogError(...args) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => mockCreateClient() }));
vi.mock("./page-data", async () => {
  const actual = await vi.importActual<typeof import("./page-data")>("./page-data");
  return {
    ...actual,
    loadAdminScholarshipsData: (...args: unknown[]) => mockLoadAdminScholarshipsData(...args),
  };
});
// Server actions are imported by the page but never invoked in render tests —
// stub to avoid pulling in the real action module (which has its own deps).
vi.mock("./actions", () => ({
  createScholarshipFromForm: vi.fn(),
  deleteScholarshipFromForm: vi.fn(),
  markScholarshipExpired: vi.fn(),
  markScholarshipUsed: vi.fn(),
  refreshScholarshipFromGivebutter: vi.fn(),
}));

// Import AFTER mocks so the page picks up the mocked dependencies.
import AdminScholarshipsPage from "./page";

// ── Fixtures ────────────────────────────────────────────────────────────────

const baseScholarship: ScholarshipWithProfile = {
  id: "s1",
  user_id: "u1",
  promo_code: "SCHOLAR2026",
  discount_amount: 400,
  reason: null,
  status: "assigned",
  year: 2026,
  used_at: null,
  created_at: "2026-04-01T00:00:00Z",
  profile: { id: "u1", name: "Alice", email: "alice@example.com" },
};

function makeData(overrides: Partial<AdminScholarshipsData> = {}): AdminScholarshipsData {
  return {
    scholarships: [],
    availableMembers: [],
    usersWithSucceededPayment: new Set(),
    paymentLookupErrorMessage: null,
    paymentLookupError: null,
    discountsApplied: [],
    errors: { scholarships: null, members: null, discounts: null },
    stats: { totalAssigned: 0, totalUsed: 0, totalExpired: 0, totalAmount: 0, usedAmount: 0 },
    ...overrides,
  };
}

function renderPage(searchParams: { error?: string } = {}) {
  return renderServerComponent(AdminScholarshipsPage({ searchParams: Promise.resolve(searchParams) }));
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("AdminScholarshipsPage", () => {
  beforeEach(() => {
    mockHasAdminRole.mockReset().mockResolvedValue(true);
    mockRedirect.mockReset().mockImplementation((_url: string): never => {
      throw new Error("NEXT_REDIRECT");
    });
    mockLogError.mockReset();
    mockLoadAdminScholarshipsData.mockReset().mockResolvedValue(makeData());
  });
  afterEach(() => cleanup());

  it("redirects to /admin when the user lacks the finance role", async () => {
    mockHasAdminRole.mockResolvedValueOnce(false);

    await expect(renderPage()).rejects.toThrow("NEXT_REDIRECT");

    expect(mockRedirect).toHaveBeenCalledWith("/admin");
    expect(mockLoadAdminScholarshipsData).not.toHaveBeenCalled();
  });

  it("renders the error banner when searchParams.error is set", async () => {
    const { getByRole } = await renderPage({ error: NO_SUCCEEDED_PAYMENT_MESSAGE });

    const alert = getByRole("alert");
    expect(alert).toHaveTextContent(NO_SUCCEEDED_PAYMENT_MESSAGE);
    expect(alert.className).toContain("alert-error");
  });

  it("renders the warning banner when the loader returns paymentLookupErrorMessage", async () => {
    mockLoadAdminScholarshipsData.mockResolvedValueOnce(
      makeData({
        paymentLookupErrorMessage: PAYMENT_LOOKUP_DEGRADED_MESSAGE,
        paymentLookupError: { message: "rls denied" },
      }),
    );

    const { getAllByRole } = await renderPage();

    const alerts = getAllByRole("alert");
    const warning = alerts.find((el) => el.className.includes("alert-warning"));
    expect(warning).toBeDefined();
    expect(warning).toHaveTextContent(PAYMENT_LOOKUP_DEGRADED_MESSAGE);

    // The page logs the captured loader error so admins see it in Sentry.
    expect(mockLogError).toHaveBeenCalledWith(
      { message: "rls denied" },
      expect.objectContaining({ action: "AdminScholarshipsPage.usersWithSucceededPayment" }),
    );
  });

  it("enables Mark Used and hides the hint when the user has a succeeded payment", async () => {
    mockLoadAdminScholarshipsData.mockResolvedValueOnce(
      makeData({
        scholarships: [baseScholarship],
        usersWithSucceededPayment: new Set(["u1"]),
        stats: { totalAssigned: 1, totalUsed: 0, totalExpired: 0, totalAmount: 400, usedAmount: 0 },
      }),
    );

    const { getByRole, queryByText } = await renderPage();

    expect(getByRole("button", { name: "Refresh" })).toBeInTheDocument();
    const button = getByRole("button", { name: "Mark Used" });
    expect(button).not.toBeDisabled();
    expect(button).not.toHaveAttribute("aria-describedby");
    // No visible hint when payment exists.
    expect(queryByText(NO_SUCCEEDED_PAYMENT_MESSAGE)).toBeNull();
  });

  it("suppresses the per-row 'no succeeded payment' hint when the page is in degraded state", async () => {
    // When the payments lookup fails, the page-level warning banner is the source
    // of truth. Per-row hints saying "member has no succeeded payment yet" would be
    // misleading (the real reason is "we couldn't verify").
    mockLoadAdminScholarshipsData.mockResolvedValueOnce(
      makeData({
        scholarships: [baseScholarship],
        usersWithSucceededPayment: new Set(),
        paymentLookupErrorMessage: PAYMENT_LOOKUP_DEGRADED_MESSAGE,
        paymentLookupError: { message: "rls denied" },
        stats: { totalAssigned: 1, totalUsed: 0, totalExpired: 0, totalAmount: 400, usedAmount: 0 },
      }),
    );

    const { getByRole, queryByText } = await renderPage();

    const button = getByRole("button", { name: "Mark Used" });
    expect(button).toBeDisabled();
    // No aria-describedby in degraded state (the warning banner explains the situation).
    expect(button).not.toHaveAttribute("aria-describedby");
    // No per-row "no succeeded payment yet" hint.
    expect(queryByText(NO_SUCCEEDED_PAYMENT_MESSAGE)).toBeNull();
  });

  it("logs each captured loader error with action context", async () => {
    const scholarshipsErr = { message: "rls denied (scholarships)" };
    const membersErr = { message: "rls denied (members)" };
    const discountsErr = { message: "rls denied (discounts)" };
    mockLoadAdminScholarshipsData.mockResolvedValueOnce(
      makeData({ errors: { scholarships: scholarshipsErr, members: membersErr, discounts: discountsErr } }),
    );

    await renderPage();

    expect(mockLogError).toHaveBeenCalledWith(
      scholarshipsErr,
      expect.objectContaining({ action: "AdminScholarshipsPage.scholarships" }),
    );
    expect(mockLogError).toHaveBeenCalledWith(
      membersErr,
      expect.objectContaining({ action: "AdminScholarshipsPage.members" }),
    );
    expect(mockLogError).toHaveBeenCalledWith(
      discountsErr,
      expect.objectContaining({ action: "AdminScholarshipsPage.discounts" }),
    );
  });

  it("disables Mark Used and shows the visible hint when the user lacks a succeeded payment", async () => {
    mockLoadAdminScholarshipsData.mockResolvedValueOnce(
      makeData({
        scholarships: [baseScholarship],
        usersWithSucceededPayment: new Set(),
        stats: { totalAssigned: 1, totalUsed: 0, totalExpired: 0, totalAmount: 400, usedAmount: 0 },
      }),
    );

    const { getByRole, getByText } = await renderPage();

    const button = getByRole("button", { name: "Mark Used" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-describedby", "mark-used-help-s1");

    const hint = getByText(NO_SUCCEEDED_PAYMENT_MESSAGE);
    expect(hint.id).toBe("mark-used-help-s1");
  });
});
