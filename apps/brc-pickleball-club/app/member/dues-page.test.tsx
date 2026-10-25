// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const { session, home, dues, gates } = vi.hoisted(() => ({
  session: vi.fn(),
  home: vi.fn(),
  dues: vi.fn(),
  gates: vi.fn(),
}));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: session }));
vi.mock("@/lib/playaos/member-dashboard", () => ({
  readMemberHome: home,
  projectDashboardGates: gates,
}));
vi.mock("@/lib/playaos/member-dues", () => ({ readMemberDues: dues }));
vi.mock("./_components/PayDuesButton", () => ({
  PayDuesButton: ({ amount }: { amount: number }) => <button type="button">Pay dues (${amount})</button>,
}));
import MemberHomePage from "./page";
import MemberDuesPage from "./dues/page";
const summary = { year: 2031, items: [], totalPaid: null, history: [] };
beforeEach(() => {
  vi.resetAllMocks();
  gates.mockReturnValue({ items: [], next: null });
  session.mockResolvedValue({ claims: { profileId: "self", orgId: "camp" }, session: { accessToken: "actor-token" } });
  home.mockResolvedValue({ dashboard: null, bootstrap: null, dues: null, year: 2031 });
  dues.mockResolvedValue({ data: summary, payableAmount: null });
});
afterEach(cleanup);
it("shows unavailable dashboard, preparation and payments without claiming empty or completed states", async () => {
  render(await MemberHomePage());
  expect(screen.getByRole("alert").textContent).toContain("unavailable");
  expect(screen.getByText(/preparation status is unavailable/)).toBeTruthy();
  expect(screen.getByText(/Dues are temporarily unavailable/)).toBeTruthy();
  expect(screen.queryByText("No dues on record.")).toBeNull();
  expect(screen.queryByText("Paid", { exact: true })).toBeNull();
  expect(screen.queryByRole("button", { name: /Pay dues/ })).toBeNull();
});
it("uses shared dues presentation and exposes payment only for a known positive balance", async () => {
  home.mockResolvedValue({
    dashboard: null,
    bootstrap: null,
    dues: {
      data: {
        ...summary,
        items: [{ id: "dues", label: "Camp dues", status: "unpaid", amountOwed: 100, amountPaid: 0, balance: 100 }],
      },
      payableAmount: 100,
    },
    year: 2031,
  });
  render(await MemberHomePage());
  expect(screen.getByText("Unpaid", { exact: true })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Pay dues ($100)" })).toBeTruthy();
  expect(screen.getByRole("link", { name: "View dues and payment history" }).getAttribute("href")).toBe("/member/dues");
});
it("keeps a genuine empty dues response distinct from an explicit paid state", async () => {
  render(await MemberDuesPage());
  expect(screen.getByText("No dues on record.")).toBeTruthy();
  expect(screen.queryByText("$0.00", { exact: true })).toBeNull();
  expect(screen.queryByText("Paid", { exact: true })).toBeNull();
  expect(screen.queryByRole("button", { name: /Pay dues/ })).toBeNull();
});
it("does not infer paid from unknown money or zero balance", async () => {
  dues.mockResolvedValue({
    data: {
      ...summary,
      totalPaid: null,
      items: [{ id: "dues", label: "Camp dues", status: "unknown", amountOwed: null, amountPaid: null, balance: 0 }],
    },
    payableAmount: 0,
  });
  render(await MemberDuesPage());
  expect(screen.getByText("Status unavailable")).toBeTruthy();
  expect(screen.getAllByText("Unavailable").length).toBe(3);
  expect(screen.queryByText("Paid", { exact: true })).toBeNull();
  expect(screen.queryByRole("button", { name: /Pay dues/ })).toBeNull();
});
it("offers a read reload when payment history or dues cannot be read", async () => {
  dues.mockRejectedValue(new Error("History unavailable"));
  render(await MemberDuesPage());
  expect(screen.getByText(/Dues are temporarily unavailable/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Reload dues" }).getAttribute("href")).toBe("/member/dues");
  expect(screen.queryByText("No payments recorded yet.")).toBeNull();
});

it("offers the API-selected next action through the supported onboarding route", async () => {
  home.mockResolvedValue({
    year: 2031,
    bootstrap: {},
    dues: null,
    dashboard: {
      profile: { firstName: "Ada", name: "Ada", playaName: null, homeCity: null, bio: null },
      yearsAttended: [],
      upcomingShiftCount: 0,
      importantDates: [],
      pendingDocuments: [],
      upcomingMeetings: [],
    },
  });
  gates.mockReturnValue({ items: [], next: { label: "Confirm attendance", href: "/member/onboarding" } });
  render(await MemberHomePage());
  expect(screen.getByRole("link", { name: "Next: Confirm attendance" }).getAttribute("href")).toBe(
    "/member/onboarding",
  );
  expect(screen.getByRole("link", { name: "Edit profile" }).getAttribute("href")).toBe("/member/profile");
});
