// @vitest-environment jsdom
import { setImmediate as nextSchedulerTurn } from "node:timers/promises";
import type { MemberBootstrap, MemberGateId } from "@playaos/api-client";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { session, org, bootstrap, update } = vi.hoisted(() => ({
  session: vi.fn(),
  org: vi.fn(),
  bootstrap: vi.fn(),
  update: vi.fn(),
}));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: session }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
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
  update.mockReset();
  org.mockReset().mockResolvedValue({ id: "camp", configuredActiveCampYear: 2027 });
  session.mockReset().mockResolvedValue({
    claims: { orgId: "camp", profileId },
    client: { org: { get: org }, members: { bootstrap, updateOnboarding: update } },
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
  expect(bootstrap).toHaveBeenCalledTimes(4);
});

it("retries only the canonical read after an acknowledged attendance write and unavailable reload", async () => {
  bootstrap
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
  expect(bootstrap).toHaveBeenCalledTimes(3);
});

it("shows mutation failure without advancing an authoritative gate", async () => {
  bootstrap.mockResolvedValue(snapshot("attendance"));
  update.mockRejectedValue(new Error("Rejected"));
  render(await MemberOnboardingPage());
  fireEvent.click(screen.getByRole("button", { name: "Yes, I'm attending!" }));
  await waitFor(() =>
    expect(screen.getAllByText("Could not complete this request. Reload and try again.").length).toBeGreaterThan(0),
  );
  expect(bootstrap).toHaveBeenCalledTimes(1);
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
