// @vitest-environment jsdom
import { setImmediate as nextSchedulerTurn } from "node:timers/promises";
import { ApiClientError, type MemberBootstrap, type MemberGateId } from "@playaos/api-client";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { session, selection, events, org, bootstrap, update, remember } = vi.hoisted(() => ({
  remember: vi.fn(),
  session: vi.fn(),
  selection: vi.fn(),
  events: vi.fn(),
  org: vi.fn(),
  bootstrap: vi.fn(),
  update: vi.fn(),
}));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: session }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: selection }));
vi.mock("@/lib/playaos/remember-event-selection", () => ({ rememberEventSelection: remember }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
  notFound: () => {
    throw new Error("not-found");
  },
}));
vi.mock("@/lib/playaos/member", () => ({
  getMyMember: async () => ({ name: "Test Member", firstName: "Test", lastName: "Member" }),
}));
vi.mock("../_components/MemberNav", () => ({ MemberNav: () => <nav>Member navigation</nav> }));
vi.mock("../_components/UserMenuDropdown", () => ({ UserMenuDropdown: () => <span>Member menu</span> }));
import MemberLayout from "../layout";
import MemberOnboardingPage from "./page";

const profileId = "11111111-1111-4111-8111-111111111111";
function snapshot(nextGate: MemberGateId | null): MemberBootstrap {
  return {
    year: 2027,
    eventId: null,
    profile: {
      id: profileId,
      name: "Test Member",
      email: "test@example.test",
      role: "member",
      isDeveloper: false,
      firstName: "Test",
      lastName: "Member",
      phone: "555",
      emergencyContactName: "Friend",
      emergencyContactPhone: "556",
      dietaryRestrictions: ["none"],
      tshirtSize: "M",
      profilePhotoPath: null,
      onboardingPasswordDone: nextGate !== "account",
      playaName: null,
      homeCity: null,
      bio: null,
      referralCode: null,
      otherAllergies: null,
      hasEpipen: false,
    },
    campYear: {
      attendanceResponse: nextGate === "attendance" ? null : "attending",
      transportMode: "personal_vehicle",
      shelterWizardDone: nextGate === null,
    },
    confirmedShelterAssignment: null,
    unsignedDocuments: [],
    gates: {
      year: 2027,
      eventId: null,
      nextGate,
      remainingCount: nextGate ? 1 : 0,
      totalCount: 5,
      steps: nextGate ? [{ id: nextGate, status: "pending", skippable: nextGate === "account", requirements: [] }] : [],
    },
  };
}
beforeEach(() => {
  bootstrap.mockReset();
  remember.mockReset().mockResolvedValue(undefined);
  update.mockReset();
  org.mockReset().mockResolvedValue({ id: "camp", configuredActiveCampYear: 2027 });
  selection.mockReset().mockResolvedValue({ kind: "none" });
  events.mockReset().mockResolvedValue([]);
  session.mockReset().mockResolvedValue({
    claims: { orgId: "camp", profileId },
    client: { org: { get: org }, members: { bootstrap, updateOnboarding: update }, events: { list: events } },
  });
});
afterEach(async () => {
  await act(async () => {
    cleanup();
    await nextSchedulerTurn();
  });
});

it("follows API attendance, account and shelter gates through the actual shared flow", async () => {
  let next: MemberGateId | null = "attendance";
  bootstrap.mockImplementation(async () => snapshot(next));
  update.mockImplementation(
    async (payload: { attendanceResponse?: string; onboardingPasswordDone?: boolean; shelterWizardDone?: boolean }) => {
      if (payload.attendanceResponse) next = "account";
      else if (payload.onboardingPasswordDone) next = "shelter";
      else if (payload.shelterWizardDone) next = null;
      return { profileId, year: payload.onboardingPasswordDone ? null : 2027 };
    },
  );
  render(await MemberOnboardingPage());
  expect(screen.getByText(/BRC Pickleball Club 2027/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Yes, I'm attending!" }));
  await screen.findByRole("heading", { name: "Your account is ready" });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  const undecided = await screen.findByRole("button", { name: /I haven't decided yet/ });
  fireEvent.click(undecided);
  await screen.findByRole("heading", { name: "Your camp preparation is complete" });
  expect(update.mock.calls.map(([payload]) => payload)).toEqual([
    { attendanceResponse: "attending", year: 2027 },
    { onboardingPasswordDone: true, year: 2027 },
    { shelterWizardDone: true, year: 2027 },
  ]);
  // The page read, then per write a re-read of the rendered scope and the reload.
  expect(bootstrap).toHaveBeenCalledTimes(7);
});

it("retries only the canonical read after an acknowledged attendance write and unavailable reload", async () => {
  bootstrap
    .mockResolvedValueOnce(snapshot("attendance"))
    // The write re-reads the rendered scope first; the reload after it is what fails.
    .mockResolvedValueOnce(snapshot("attendance"))
    .mockRejectedValueOnce(new Error("Read unavailable"))
    .mockResolvedValue(snapshot("account"));
  update.mockResolvedValue({ profileId, year: 2027 });
  render(await MemberOnboardingPage());
  fireEvent.click(screen.getByRole("button", { name: "Yes, I'm attending!" }));
  const retry = await screen.findByRole("button", { name: "Retry progress" });
  expect(screen.queryByRole("heading", { name: "Your account is ready" })).toBeNull();
  fireEvent.click(retry);
  await screen.findByRole("heading", { name: "Your account is ready" });
  expect(update).toHaveBeenCalledTimes(1);
  expect(bootstrap).toHaveBeenCalledTimes(4);
});

it("shows mutation failure without advancing an authoritative gate", async () => {
  bootstrap.mockResolvedValue(snapshot("attendance"));
  update.mockRejectedValue(new Error("Rejected"));
  render(await MemberOnboardingPage());
  fireEvent.click(screen.getByRole("button", { name: "Yes, I'm attending!" }));
  await waitFor(() =>
    expect(screen.getAllByText("Could not complete this request. Reload and try again.").length).toBeGreaterThan(0),
  );
  // The page read and the write's re-read of the rendered scope; no reload after a failed write.
  expect(bootstrap).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("heading", { name: "Your account is ready" })).toBeNull();
});

it("keeps exactly the root main landmark when BRC embeds shell and preparation", async () => {
  bootstrap.mockResolvedValue(snapshot("attendance"));
  const page = await MemberOnboardingPage();
  const layout = await MemberLayout({ children: page });
  render(<main>{layout}</main>);
  expect(screen.getAllByRole("main")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Yes, I'm attending!" })).toBeTruthy();
});

const EVENT_A = "33333333-3333-4333-8333-333333333333";

it("shows and completes the selected event's gates for that event's year (playa-0i3qp.11.109)", async () => {
  selection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "cookie" });
  const scoped = (gate: MemberGateId | null) => {
    const base = snapshot(gate);
    return { ...base, year: 2028, eventId: EVENT_A, gates: { ...base.gates, year: 2028, eventId: EVENT_A } };
  };
  let next: MemberGateId | null = "attendance";
  bootstrap.mockImplementation(async () => scoped(next));
  update.mockImplementation(async () => {
    next = "account";
    return { profileId, year: 2028 };
  });
  render(await MemberOnboardingPage());
  expect(screen.getByText(/BRC Pickleball Club 2028/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Yes, I'm attending!" }));
  await screen.findByRole("heading", { name: "Your account is ready" });
  expect(update).toHaveBeenCalledWith({ attendanceResponse: "attending", year: 2028, eventId: EVENT_A });
  expect(bootstrap.mock.calls.every(([scope]) => scope?.eventId === EVENT_A)).toBe(true);
});

it("writes to the event the form rendered after another tab selects a different event (playa-0i3qp.11.109)", async () => {
  const EVENT_B = "44444444-4444-4444-8444-444444444444";
  selection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "cookie" });
  let next: MemberGateId | null = "attendance";
  bootstrap.mockImplementation(async (scope?: { eventId?: string }) => {
    const base = snapshot(next);
    const eventId = scope?.eventId ?? null;
    return { ...base, year: 2028, eventId, gates: { ...base.gates, year: 2028, eventId } };
  });
  update.mockImplementation(async () => {
    next = "account";
    return { profileId, year: 2028 };
  });
  render(await MemberOnboardingPage());
  selection.mockResolvedValue({ kind: "event", eventId: EVENT_B, source: "cookie" });
  fireEvent.click(screen.getByRole("button", { name: "Yes, I'm attending!" }));
  await screen.findByRole("heading", { name: "Your account is ready" });
  expect(update).toHaveBeenCalledWith({ attendanceResponse: "attending", year: 2028, eventId: EVENT_A });
  expect(bootstrap.mock.calls.some(([scope]) => scope?.eventId === EVENT_B)).toBe(false);
});

it("asks which event the member is here for when the camp year has several (playa-0i3qp.11.109)", async () => {
  bootstrap.mockRejectedValue(
    new ApiClientError(409, "EVENT_REQUIRED", "Year 2027 matches more than one event", undefined, {
      year: 2027,
      candidates: [],
    }),
  );
  events.mockResolvedValue([
    { id: EVENT_A, name: "Spring open", status: "published", startDate: "2027-04-10", endDate: null, timezone: null },
  ]);
  render(await MemberLayout({ children: await MemberOnboardingPage() }));
  expect(screen.getByRole("heading", { name: "Which event are you here for?" })).toBeTruthy();
  // No candidates: the 409's year is not known to belong to the event, so the link carries none.
  expect(screen.getByRole("link", { name: /Spring open/ }).getAttribute("href")).toBe(`?eventId=${EVENT_A}`);
  expect(screen.getByText("Member navigation")).toBeTruthy();
});

it("offers the 409's candidates, undated ones included, with the year each choice needs (playa-0i3qp.11.109)", async () => {
  const UNDATED = "55555555-5555-4555-8555-555555555555";
  const DRAFT = "66666666-6666-4666-8666-666666666666";
  const ELSEWHERE = "77777777-7777-4777-8777-777777777777";
  bootstrap.mockRejectedValue(
    new ApiClientError(409, "EVENT_REQUIRED", "Year 2027 matches more than one event", undefined, {
      year: 2027,
      candidates: [
        { id: EVENT_A, name: "Spring open" },
        { id: UNDATED, name: "Pop-up ladder" },
        { id: DRAFT, name: "Secret draft" },
      ],
    }),
  );
  events.mockResolvedValue([
    { id: EVENT_A, name: "Spring open", status: "published", startDate: "2027-04-10", endDate: null, timezone: null },
    { id: UNDATED, name: "Pop-up ladder", status: "published", startDate: null, endDate: null, timezone: null },
    { id: ELSEWHERE, name: "Winter league", status: "published", startDate: "2027-01-05", endDate: null, timezone: null },
  ]);
  render(await MemberOnboardingPage());
  const links = screen.getAllByRole("link");
  expect(links.map((link) => link.textContent)).toEqual(["Spring open2027-04-10", "Pop-up ladder"]);
  expect(screen.getByRole("link", { name: /Pop-up ladder/ }).getAttribute("href")).toBe(
    `?eventId=${UNDATED}&year=2027`,
  );
  expect(screen.queryByText("Secret draft")).toBeNull();
});

it("offers every published event by id alone when the 409 names no candidates (#2509 review)", async () => {
  const UNDATED = "55555555-5555-4555-8555-555555555555";
  bootstrap.mockRejectedValue(
    new ApiClientError(409, "EVENT_REQUIRED", "Year 2027 matches more than one event", undefined, { year: 2027 }),
  );
  events.mockResolvedValue([
    { id: EVENT_A, name: "Spring open", status: "published", startDate: "2028-04-10", endDate: null, timezone: null },
    { id: UNDATED, name: "Pop-up ladder", status: "published", startDate: null, endDate: null, timezone: null },
  ]);
  render(await MemberOnboardingPage());
  // A 2028 event linked with year=2027 would fail the API's year check: fallback choices carry no year.
  expect(screen.getByRole("link", { name: /Spring open/ }).getAttribute("href")).toBe(`?eventId=${EVENT_A}`);
  expect(screen.getByRole("link", { name: /Pop-up ladder/ }).getAttribute("href")).toBe(`?eventId=${UNDATED}`);
});

it("remembers a link's event, with its year, only once the read under it succeeded (#2509 review)", async () => {
  selection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link", year: 2027 });
  bootstrap.mockResolvedValue(snapshot("attendance"));
  render(await MemberOnboardingPage());
  await waitFor(() => expect(remember).toHaveBeenCalledWith(`${EVENT_A}:2027`));
});

it.each([
  ["an event of another year (400)", new ApiClientError(400, "VALIDATION", "year does not match the event")],
  ["a hidden event (404)", new ApiClientError(404, "NOT_FOUND", "Event not found")],
  ["an ambiguous year (409)", new ApiClientError(409, "EVENT_REQUIRED", "Pick one", undefined, { year: 2027 })],
])("does not keep a link pair the read rejects: %s (#2509 review)", async (_label, error) => {
  selection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link", year: 2027 });
  bootstrap.mockRejectedValue(error);
  try {
    render(await MemberOnboardingPage());
  } catch {
    // 404 is notFound() and 400 reaches the error boundary; either way nothing is remembered.
  }
  await nextSchedulerTurn();
  expect(remember).not.toHaveBeenCalled();
});

it("tells the member to reload when the rendered scope goes stale on refresh (playa-0i3qp.11.109)", async () => {
  bootstrap
    .mockResolvedValueOnce(snapshot("attendance"))
    .mockResolvedValueOnce(snapshot("attendance"))
    .mockRejectedValue(new ApiClientError(404, "NOT_FOUND", "Event not found"));
  update.mockResolvedValue({ profileId, year: 2027 });
  render(await MemberOnboardingPage());
  fireEvent.click(screen.getByRole("button", { name: "Yes, I'm attending!" }));
  expect(await screen.findByText(/This page is out of date\. Reload and try again\./)).toBeTruthy();
});

it("is 404 for a linked event the member cannot see (playa-0i3qp.11.109)", async () => {
  selection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link" });
  bootstrap.mockRejectedValue(new ApiClientError(404, "NOT_FOUND", "Event not found"));
  await expect(MemberOnboardingPage()).rejects.toThrow("not-found");
  expect(events).not.toHaveBeenCalled();
});
