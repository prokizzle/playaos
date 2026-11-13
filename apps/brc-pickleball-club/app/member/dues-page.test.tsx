// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { session, selection, home, dues, gates } = vi.hoisted(() => ({
  session: vi.fn(),
  selection: vi.fn(),
  home: vi.fn(),
  dues: vi.fn(),
  gates: vi.fn(),
}));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: session }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: selection }));
vi.mock("@/lib/playaos/member-dashboard", () => ({
  readMemberHome: home,
  projectDashboardGates: gates,
}));
vi.mock("@/lib/playaos/member-dues", () => ({ readMemberDues: dues }));
vi.mock("./_components/RememberLinkSelection", () => ({
  RememberLinkSelection: ({ selection }: { selection: { kind: string; eventId?: string } }) => (
    <i data-testid="remember">{selection.eventId}</i>
  ),
}));
vi.mock("./_components/PayDuesButton", () => ({
  PayDuesButton: ({ amount }: { amount: number }) => <button type="button">Pay dues (${amount})</button>,
}));
import MemberHomePage from "./page";
import MemberDuesPage from "./dues/page";
const summary = { year: 2031, items: [], totalPaid: null, history: [] };
beforeEach(() => {
  vi.resetAllMocks();
  gates.mockReturnValue({ items: [], next: null });
  selection.mockResolvedValue({ kind: "none" });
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

it("reads the member home for the shell's selected event (playa-0i3qp.11.109)", async () => {
  const eventId = "33333333-3333-4333-8333-333333333333";
  selection.mockResolvedValue({ kind: "event", eventId, source: "cookie" });
  render(await MemberHomePage());
  expect(home).toHaveBeenCalledWith(expect.anything(), { eventId });
});

it("asks which event the member is here for when the camp year has several (playa-0i3qp.11.109)", async () => {
  const { ApiClientError } = await import("@playaos/api-client");
  const list = vi.fn().mockResolvedValue([
    {
      id: "33333333-3333-4333-8333-333333333333",
      name: "Spring open",
      status: "published",
      startDate: "2031-04-10",
      endDate: null,
      timezone: null,
    },
  ]);
  session.mockResolvedValue({ claims: { profileId: "self", orgId: "camp" }, client: { events: { list } } });
  home.mockRejectedValue(new ApiClientError(409, "EVENT_REQUIRED", "Year 2031 matches more than one event"));
  render(await MemberHomePage());
  expect(screen.getByRole("heading", { name: "Which event are you here for?" })).toBeTruthy();
  expect(list).toHaveBeenCalledWith({ status: "published" });
});

// A link's event is remembered only when the reads under it succeeded (#2510 review). The home page
// renders even when its scoped reads fail with a status other than 404/409 (a 400 year mismatch, a
// 5xx), so rendering alone must not store the pair: later preparation visits would read it and fail.
describe("remembering a link's event on the member home (#2510 review)", () => {
  const eventId = "33333333-3333-4333-8333-333333333333";
  const dashboard = {
    profile: { firstName: "Ada", name: "Ada", playaName: null, homeCity: null, bio: null },
    yearsAttended: [],
    upcomingShiftCount: 0,
    importantDates: [],
    pendingDocuments: [],
    upcomingMeetings: [],
  };

  beforeEach(() => {
    selection.mockResolvedValue({ kind: "event", eventId, source: "link", year: 2031 });
  });

  it("remembers the link when its dashboard and preparation reads succeeded", async () => {
    // A participant's preparation read: the bootstrap carries the member's campYear (playa-0i3qp.11.143).
    home.mockResolvedValue({ dashboard, bootstrap: { campYear: { attendanceResponse: "attending" } }, dues: null, year: 2031 });
    render(await MemberHomePage());
    expect(screen.getByTestId("remember").textContent).toBe(eventId);
  });

  it.each([
    ["both reads", { dashboard: null, bootstrap: null }],
    ["the preparation read", { dashboard, bootstrap: null }],
    ["the dashboard read", { dashboard: null, bootstrap: {} }],
  ])("does not remember the link when %s under it failed", async (_label, reads) => {
    home.mockResolvedValue({ ...reads, dues: null, year: 2031 });
    render(await MemberHomePage());
    expect(screen.queryByTestId("remember")).toBeNull();
  });

  // The retry link must retry the link's event, not the remembered one (#2510 review, r4559498533).
  it("keeps the link's event and year in the dashboard retry link", async () => {
    home.mockResolvedValue({ dashboard: null, bootstrap: null, dues: null, year: 2031 });
    render(await MemberHomePage());
    expect(screen.getByRole("link", { name: "Reload dashboard" }).getAttribute("href")).toBe(
      `/member?eventId=${eventId}&year=2031`,
    );
  });

  it("retries a remembered event with a bare link, which the cookie already carries", async () => {
    selection.mockResolvedValue({ kind: "event", eventId, source: "cookie" });
    home.mockResolvedValue({ dashboard: null, bootstrap: null, dues: null, year: 2031 });
    render(await MemberHomePage());
    expect(screen.getByRole("link", { name: "Reload dashboard" }).getAttribute("href")).toBe("/member");
  });
});
