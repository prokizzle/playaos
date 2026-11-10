// @vitest-environment jsdom
import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderServerComponent } from "../../../test/server-component";

const { mockRequireAdminContext, mockHasAdminRole, mockGetRequestEventScope, mockLoadData } = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockGetRequestEventScope: vi.fn(),
  mockLoadData: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: mockRequireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: mockHasAdminRole }));
vi.mock("@/lib/request-event-scope", () => ({
  getRequestEventScope: mockGetRequestEventScope,
  eventScopeToken: () => "token",
}));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: vi.fn() }));
vi.mock("./page-data", () => ({ loadAdminScholarshipsData: mockLoadData }));
vi.mock("./actions", () => ({
  createScholarshipFromForm: vi.fn(),
  deleteScholarshipFromForm: vi.fn(),
  markScholarshipExpired: vi.fn(),
  markScholarshipUsed: vi.fn(),
  reactivateScholarship: vi.fn(),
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
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
    mockGetRequestEventScope.mockResolvedValue({ kind: "annual", year: 2026 });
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

describe("AdminScholarshipsPage row actions", () => {
  const row = (status: "assigned" | "used" | "expired") => ({
    id: `sch-${status}`,
    userId: "member-1",
    profileName: "Member One",
    profileEmail: "member@example.com",
    promoCode: "SCHOLAR26",
    discountAmount: "250",
    reason: null,
    status,
    usedAt: null,
    createdAt: null,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockHasAdminRole.mockResolvedValue(true);
    mockRequireAdminContext.mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" });
    mockGetRequestEventScope.mockResolvedValue({ kind: "annual", year: 2026 });
  });

  it("offers Reactivate only on an expired scholarship", async () => {
    mockLoadData.mockResolvedValueOnce({ ...EMPTY_DATA, scholarshipRows: [row("expired")] });

    const view = await renderServerComponent(AdminScholarshipsPage({ searchParams: Promise.resolve({}) }));

    expect(view.queryByText("Reactivate")).not.toBeNull();
    expect(view.queryByText("Expire")).toBeNull();
    expect(view.queryByText("Mark Used")).toBeNull();
  });

  it("does not offer Reactivate on assigned or used scholarships", async () => {
    mockLoadData.mockResolvedValueOnce({ ...EMPTY_DATA, scholarshipRows: [row("assigned"), row("used")] });

    const view = await renderServerComponent(AdminScholarshipsPage({ searchParams: Promise.resolve({}) }));

    expect(view.queryByText("Reactivate")).toBeNull();
    expect(view.queryByText("Expire")).not.toBeNull();
  });
});
