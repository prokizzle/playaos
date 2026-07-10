// @vitest-environment jsdom
import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "../../../test/server-component";

const { mockRequireAdminContext, mockHasAdminRole, mockGetActiveYear, mockLoadData } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockGetActiveYear: vi.fn(),
  mockLoadData: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));
vi.mock("@playa-os/portal-data/queries/active-year", () => ({ getActiveYear: mockGetActiveYear }));
vi.mock("./page-data", () => ({ loadAdminScholarshipsData: mockLoadData }));
vi.mock("./actions", () => ({
  createScholarshipFromForm: vi.fn(),
  deleteScholarshipFromForm: vi.fn(),
  markScholarshipExpired: vi.fn(),
  markScholarshipUsed: vi.fn(),
  refreshScholarshipsFromGivebutter: vi.fn(),
}));
// The refresh button is a client component (useRouter/useTransition) with its own tests; stub it
// so the server-component page test doesn't need the next/navigation router.
vi.mock("./refresh-from-givebutter-button", () => ({ RefreshFromGivebutterButton: () => null }));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children, disabled }: { children?: ReactNode; disabled?: boolean }) => (
    <button type="button" disabled={disabled}>
      {children}
    </button>
  ),
  Card: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));

import AdminScholarshipsPage from "./page";

const EMPTY_DATA = {
  scholarshipRows: [],
  availableMembers: [],
  discountsApplied: [],
  stats: { totalAssigned: 0, totalUsed: 0, totalExpired: 0, totalAmount: 0, usedAmount: 0 },
  usersWithSucceededPayment: new Set<string>(),
  paymentLookupErrorMessage: null as string | null,
};

describe("AdminScholarshipsPage banners", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHasAdminRole.mockResolvedValue(true);
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1" });
    mockGetActiveYear.mockResolvedValue({ year: 2026 });
    mockLoadData.mockResolvedValue(EMPTY_DATA);
  });

  it("renders the action-error banner from searchParams.error", async () => {
    const view = await renderServerComponent(
      AdminScholarshipsPage({ searchParams: Promise.resolve({ error: "Member has no succeeded payment yet" }) }),
    );

    expect(view.getByRole("alert").textContent).toContain("Member has no succeeded payment yet");
  });

  it("renders the payment-lookup degraded banner when the loader reports it", async () => {
    mockLoadData.mockResolvedValueOnce({
      ...EMPTY_DATA,
      paymentLookupErrorMessage: "We couldn't verify payment status",
    });

    const view = await renderServerComponent(AdminScholarshipsPage({ searchParams: Promise.resolve({}) }));

    expect(view.container.textContent).toContain("We couldn't verify payment status");
  });
});
