// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  context: vi.fn(),
  scope: vi.fn(),
  page: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`redirect:${path}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireOrgContext: mocks.context }));
vi.mock("@playa-os/portal-data/payments/member-page", () => {
  class MemberPaymentsUnavailableError extends Error {}
  return { getMemberPaymentsPage: mocks.page, MemberPaymentsUnavailableError };
});
vi.mock("@/lib/request-event-context", () => ({ MEMBER_EVENT_OPTIONS: { publishedOnly: true } }));
vi.mock("@/lib/request-event-scope", () => ({ getRequestEventScope: mocks.scope }));
vi.mock("@/components/member-scope-unavailable", () => ({
  MemberScopeUnavailable: ({ scope }: { scope: { kind: string } }) => <p>unavailable:{scope.kind}</p>,
}));
vi.mock("@/components/payments/payment-history", () => ({
  PaymentHistory: ({ payments }: { payments: { id: string }[] }) => <p>history:{payments.length}</p>,
}));

import { MemberPaymentsUnavailableError } from "@playa-os/portal-data/payments/member-page";

import MemberPaymentsPage from "./page";

const PAGE = {
  year: 2031,
  eventId: "evt-a",
  duesStatus: {
    hasPaidBaseDues: true,
    hasPaidRvDues: false,
    ownsRvShelter: false,
    rvAmperage: null,
    rvType: null,
    totalPaid: 450,
  },
  payments: [{ id: "p1", amount: 450, paymentMethod: "card", paymentStatus: "completed", paymentDate: "2031-05-01" }],
  donationWidgetId: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.context.mockResolvedValue({ orgId: "org-1", profileId: "member-1", role: "member" });
  mocks.scope.mockReset().mockResolvedValue({ kind: "event", event: { id: "evt-a" }, year: 2031 });
  mocks.page.mockReset().mockResolvedValue(PAGE);
});

afterEach(() => cleanup());

describe("MemberPaymentsPage (ADR-132, playa-0i3qp.11.2.21)", () => {
  it("loads the request event's dues and payments, never the clock year", async () => {
    render(await MemberPaymentsPage());

    expect(mocks.scope).toHaveBeenCalledWith(
      { orgId: "org-1", profileId: "member-1", role: "member" },
      "read_member_event",
      { publishedOnly: true },
    );
    expect(mocks.page).toHaveBeenCalledWith({
      orgId: "org-1",
      profileId: "member-1",
      scope: { year: 2031, eventId: "evt-a" },
    });
    expect(screen.getByText("history:1")).toBeInTheDocument();
  });

  it("carries the event to the pay links, so an inferred event survives the click (#2361 review)", async () => {
    mocks.page.mockResolvedValue({
      ...PAGE,
      duesStatus: { ...PAGE.duesStatus, hasPaidBaseDues: false, ownsRvShelter: true, hasPaidRvDues: false },
    });

    render(await MemberPaymentsPage());

    expect(screen.getByRole("link", { name: "Pay Dues" })).toHaveAttribute("href", "/member/pay-dues?eventId=evt-a");
    expect(screen.getByRole("link", { name: "Pay RV Fee" })).toHaveAttribute(
      "href",
      "/member/pay-rv-fees?eventId=evt-a",
    );
  });

  it("keeps the plain pay links on the annual path", async () => {
    mocks.scope.mockResolvedValue({ kind: "annual", year: 2030 });
    mocks.page.mockResolvedValue({
      ...PAGE,
      duesStatus: { ...PAGE.duesStatus, hasPaidBaseDues: false, ownsRvShelter: true, hasPaidRvDues: false },
    });

    render(await MemberPaymentsPage());

    expect(screen.getByRole("link", { name: "Pay Dues" })).toHaveAttribute("href", "/member/pay-dues");
    expect(screen.getByRole("link", { name: "Pay RV Fee" })).toHaveAttribute("href", "/member/pay-rv-fees");
  });

  it("reads the annual year with no event on the annual path", async () => {
    mocks.scope.mockResolvedValue({ kind: "annual", year: 2030 });

    await MemberPaymentsPage();

    expect(mocks.page).toHaveBeenCalledWith(expect.objectContaining({ scope: { year: 2030, eventId: undefined } }));
  });

  it("asks for an event instead of loading payments when the year is ambiguous", async () => {
    mocks.scope.mockResolvedValue({ kind: "event_required", year: 2031, candidates: [] });

    render(await MemberPaymentsPage());

    expect(screen.getByText("unavailable:event_required")).toBeInTheDocument();
    expect(mocks.page).not.toHaveBeenCalled();
  });

  it("sends a member with no dues row in the scope to apply", async () => {
    mocks.page.mockRejectedValue(new MemberPaymentsUnavailableError("none"));

    await expect(MemberPaymentsPage()).rejects.toThrow("redirect:/apply");
  });

  it("does not hide an unexpected loader failure behind the apply redirect", async () => {
    mocks.page.mockRejectedValue(new Error("db down"));

    await expect(MemberPaymentsPage()).rejects.toThrow("db down");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
