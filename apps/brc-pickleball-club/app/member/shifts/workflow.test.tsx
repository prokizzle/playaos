// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Shift, ShiftSignup } from "@playaos/api-client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { session, org, list, signupAction, cancelAction, loadAction, refresh } = vi.hoisted(() => ({
  session: vi.fn(),
  org: vi.fn(),
  list: vi.fn(),
  signupAction: vi.fn(),
  cancelAction: vi.fn(),
  loadAction: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: session }));
vi.mock("./actions", () => ({
  signupForMemberShift: signupAction,
  cancelMemberShiftSignup: cancelAction,
  loadShiftSignupState: loadAction,
}));

import ShiftsPage from "./page";
import { projectMemberShift } from "@/lib/playaos/member-shifts";

const PROFILE = "camp-profile-id";
const AUTH_SUBJECT = "different-auth-subject";
function row(id: string, userId: string, overrides: Partial<ShiftSignup> = {}): ShiftSignup {
  return { id, userId, status: "signed_up", role: null, canceledAt: null, waitlistedAt: null, ...overrides };
}
function shift(id = "kitchen", signups: ShiftSignup[] = []): Shift {
  return {
    id,
    orgId: "brc-org",
    year: 2027,
    eventId: "event-2027",
    shiftDate: "2027-08-29",
    startTime: "09:00",
    endTime: "11:00",
    maxSlots: 2,
    isPublished: true,
    selfServiceOpen: true,
    shiftType: { id: `type-${id}`, name: id === "kitchen" ? "Kitchen" : "Power", description: "Help camp" },
    shiftSignups: signups,
  };
}
function stateFor(signups: ShiftSignup[]) {
  return projectMemberShift(shift("kitchen", signups), PROFILE).state;
}
function kitchenCard() {
  const card = screen.getByRole("heading", { name: "Kitchen" }).closest("article");
  if (!card) throw new Error("Kitchen opportunity did not render");
  return within(card);
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.setSystemTime(new Date("2026-10-24T12:00:00Z"));
  session.mockResolvedValue({
    claims: { profileId: PROFILE, orgId: "brc-org", role: "member" },
    session: { accessToken: AUTH_SUBJECT },
    client: { org: { get: org }, shifts: { list } },
  });
  org.mockResolvedValue({ id: "brc-org", activeCampYear: 2026, configuredActiveCampYear: 2027 });
  list.mockResolvedValue({ data: [shift()], nextCursor: null });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("uses the camp year and verified profile projection while real shared controls sign up, waitlist and cancel", async () => {
  const occupied = row("other-active", AUTH_SUBJECT);
  const canceledOwn = row("old-own", PROFILE, { canceledAt: "2027-08-01" });
  const queuedOther = row("queued-other", "other-profile", { waitlistedAt: "2027-08-02" });
  const queuedOwn = row("existing-queue", PROFILE, { waitlistedAt: "2027-08-03" });
  list.mockResolvedValue({
    data: [shift("kitchen", [occupied, canceledOwn, queuedOther]), shift("power", [occupied, queuedOwn])],
    nextCursor: null,
  });
  signupAction.mockResolvedValue({ ok: true, value: { signupId: "new-queue", waitlisted: true } });
  cancelAction.mockResolvedValue({ ok: true, value: undefined });
  loadAction
    .mockResolvedValueOnce({
      ok: true,
      value: stateFor([occupied, row("new-queue", PROFILE, { waitlistedAt: "2027-08-04" })]),
    })
    .mockResolvedValueOnce({ ok: true, value: stateFor([occupied]) });
  render(await ShiftsPage());
  expect(list).toHaveBeenCalledWith({ year: 2027, publishedOnly: true, cursor: undefined });
  expect(kitchenCard().getByText("1/2 slots filled")).toBeTruthy();
  const power = screen.getByRole("heading", { name: "Power" }).closest("article");
  if (!power) throw new Error("Power opportunity did not render");
  expect(within(power).getByText("Waitlisted", { exact: true })).toBeTruthy();
  expect(within(power).getByRole("button", { name: "Cancel signup" })).toBeTruthy();
  fireEvent.click(kitchenCard().getByRole("button", { name: "Sign Up" }));
  await waitFor(() => expect(kitchenCard().getByText("Waitlisted", { exact: true })).toBeTruthy());
  expect(signupAction).toHaveBeenCalledWith("kitchen");
  expect(loadAction).toHaveBeenCalledWith("kitchen");
  fireEvent.click(kitchenCard().getByRole("button", { name: "Cancel signup" }));
  await waitFor(() => expect(cancelAction).toHaveBeenCalledWith("new-queue"));
  await waitFor(() =>
    expect(kitchenCard().getByRole("button", { name: "Sign Up" }).hasAttribute("disabled")).toBe(false),
  );
  expect(refresh).toHaveBeenCalledTimes(2);
});
it("keeps the saved waitlist receipt and retries only the canonical read after a read failure", async () => {
  signupAction.mockResolvedValue({ ok: true, value: { signupId: "queued", waitlisted: true } });
  loadAction
    .mockResolvedValueOnce({ ok: false, code: "unavailable", reason: "API unavailable" })
    .mockResolvedValueOnce({ ok: true, value: stateFor([row("queued", PROFILE, { waitlistedAt: "2027-08-04" })]) });
  render(await ShiftsPage());
  fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
  await screen.findByRole("alert");
  expect(screen.getByRole("status").textContent).toContain("Waitlist request received.");
  expect(screen.getByRole("button", { name: "Sign Up" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Retry loading signup status" }));
  await screen.findByRole("button", { name: "Cancel signup" });
  expect(loadAction).toHaveBeenCalledTimes(2);
  expect(signupAction).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
});
it.each([
  { code: "rejected", reason: "Already signed up for this shift" },
  { code: "unauthorized", reason: "Your session expired. Please sign in again." },
])("shows $code errors from the real client adapter without loading or claiming success", async ({ code, reason }) => {
  signupAction.mockResolvedValue({ ok: false, code, reason });
  render(await ShiftsPage());
  fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
  expect((await screen.findByRole("alert")).textContent).toBe(reason);
  expect(loadAction).not.toHaveBeenCalled();
  expect(refresh).not.toHaveBeenCalled();
});
it("shows a real empty schedule while propagating unavailable reads instead of pretending they are empty", async () => {
  list.mockResolvedValueOnce({ data: [], nextCursor: null });
  render(await ShiftsPage());
  expect(screen.getByText("No shifts published yet. Check back closer to the burn.")).toBeTruthy();
  cleanup();
  list.mockRejectedValueOnce(new Error("Schedule unavailable"));
  await expect(ShiftsPage()).rejects.toThrow("Schedule unavailable");
  expect(screen.queryByText("No shifts published yet. Check back closer to the burn.")).toBeNull();
});

it("shows the API-owned self-signup limit and waitlist for null stored capacity", async () => {
  const occupied = Array.from({ length: 6 }, (_, i) => row(`active-${i}`, `other-${i}`));
  list.mockResolvedValue({
    data: [{ ...shift("kitchen", occupied), maxSlots: null, selfSignupCapacity: 6 }],
    nextCursor: null,
  });
  render(await ShiftsPage());
  expect(kitchenCard().getByText("6/6 slots filled")).toBeTruthy();
  expect(kitchenCard().getByRole("button", { name: "Join Waitlist" }).hasAttribute("disabled")).toBe(false);
});
it("keeps missing effective capacity unavailable instead of guessing a policy default", async () => {
  list.mockResolvedValue({ data: [{ ...shift(), maxSlots: null }], nextCursor: null });
  render(await ShiftsPage());
  expect(kitchenCard().getByText("Capacity unavailable")).toBeTruthy();
  expect(kitchenCard().getByRole("button", { name: "Signup unavailable" }).hasAttribute("disabled")).toBe(true);
  expect(signupAction).not.toHaveBeenCalled();
});
it("reconciles a rejected stale signup through a read-only retry", async () => {
  signupAction.mockResolvedValue({ ok: false, code: "rejected", reason: "Already signed up for this shift" });
  loadAction.mockResolvedValue({ ok: true, value: stateFor([row("existing", PROFILE)]) });
  render(await ShiftsPage());
  fireEvent.click(kitchenCard().getByRole("button", { name: "Sign Up" }));
  await screen.findByRole("alert");
  expect(kitchenCard().getByRole("button", { name: "Sign Up" }).hasAttribute("disabled")).toBe(true);
  fireEvent.click(kitchenCard().getByRole("button", { name: "Retry loading signup status" }));
  await screen.findByRole("button", { name: "Cancel signup" });
  expect(signupAction).toHaveBeenCalledTimes(1);
  expect(loadAction).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it.each([null, undefined])(
  "renders missing camp-year configuration %s as an unavailable schedule",
  async (configuredActiveCampYear) => {
    org.mockResolvedValue({ id: "brc-org", activeCampYear: 2026, configuredActiveCampYear });
    render(await ShiftsPage());
    expect(screen.getByRole("heading", { name: "Shifts" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("The shift schedule is currently unavailable.");
    expect(screen.queryByText("No shifts published yet. Check back closer to the burn.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign Up" })).toBeNull();
    expect(list).not.toHaveBeenCalled();
  },
);

it.each([false, undefined])(
  "disables real shared signup and cancellation when server window is %s",
  async (selfServiceOpen) => {
    list.mockResolvedValue({
      data: [
        { ...shift("kitchen"), selfServiceOpen },
        { ...shift("power", [row("own", PROFILE)]), selfServiceOpen },
      ],
      nextCursor: null,
    });
    render(await ShiftsPage());
    expect(screen.getByRole("button", { name: "Signup unavailable" }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("button", { name: "Cancel signup" }).hasAttribute("disabled")).toBe(true);
    expect(signupAction).not.toHaveBeenCalled();
    expect(cancelAction).not.toHaveBeenCalled();
  },
);
