// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const { session, dues, balance, member } = vi.hoisted(() => ({
  session: vi.fn(),
  dues: vi.fn(),
  balance: vi.fn(),
  member: vi.fn(),
}));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: session }));
vi.mock("@/lib/playaos/member", () => ({ getMyMember: member, getMyDues: dues, outstandingBalance: balance }));
vi.mock("@/lib/playaos/waiver", () => ({
  getActiveWaiver: async () => null,
  getMyWaiverStatus: vi.fn(),
  needsSigning: vi.fn(),
}));
vi.mock("./_components/PayDuesButton", () => ({ PayDuesButton: () => <button type="button">Pay dues</button> }));
import MemberHomePage from "./page";
beforeEach(() => {
  vi.clearAllMocks();
  session.mockResolvedValue({ claims: { profileId: "self", orgId: "camp" }, session: { accessToken: "member-token" } });
  member.mockResolvedValue({ name: "Member", email: "member@example.test" });
  dues.mockReset().mockResolvedValue([]);
  balance.mockReset().mockReturnValue(0);
});
afterEach(cleanup);
it("does not present a failed dues read as no record or paid up", async () => {
  dues.mockRejectedValue(new Error("API unavailable"));
  render(await MemberHomePage());
  expect(screen.getByRole("status").textContent).toContain("Dues are temporarily unavailable");
  expect(screen.queryByText("No dues on record.")).toBeNull();
  expect(screen.queryByText(/all paid up/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Pay dues" })).toBeNull();
  expect(balance).not.toHaveBeenCalled();
});
it("shows an unavailable financial state when a returned balance is unknown", async () => {
  dues.mockResolvedValue([{ balance: null }]);
  balance.mockReturnValue(null);
  render(await MemberHomePage());
  expect(screen.getByRole("status").textContent).toContain("Dues are temporarily unavailable");
  expect(screen.queryByText(/all paid up/)).toBeNull();
  expect(screen.queryByRole("button", { name: "Pay dues" })).toBeNull();
});
it("keeps a genuine empty dues response distinct from a settled balance", async () => {
  render(await MemberHomePage());
  expect(screen.getByText("No dues on record.")).toBeTruthy();
  expect(screen.queryByText(/all paid up/)).toBeNull();
});

it.each(["unpaid", null])("does not claim payment completion for a zero balance with %s status", async (paymentStatus) => {
  dues.mockResolvedValue([{ balance: "0.00", amountOwed: "0.00", amountPaid: "0.00", paymentStatus }]);
  render(await MemberHomePage());
  expect(screen.getByText("No balance currently due.")).toBeTruthy();
  expect(screen.queryByText(/all paid up/)).toBeNull();
  expect(screen.queryByText("paid", { exact: true })).toBeNull();
  expect(screen.queryByRole("button", { name: "Pay dues" })).toBeNull();
});
it("keeps the thank-you state for an explicitly settled zero balance", async () => {
  dues.mockResolvedValue([{ balance: "0.00", paymentStatus: "paid" }]);
  render(await MemberHomePage());
  expect(screen.getByText(/all paid up/)).toBeTruthy();
  expect(screen.getByText("paid", { exact: true })).toBeTruthy();
  expect(screen.queryByText("No balance currently due.")).toBeNull();
});
