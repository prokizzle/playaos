import type { MemberBootstrap } from "@playaos/api-client";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { onboardingScopeKey } from "@/lib/playaos/onboarding-rendered-scope";

import { setAttendanceResponse } from "./actions";
import { loadOnboardingSnapshot } from "./playaos-actions";
import { PlayaosOnboarding } from "./playaos-onboarding";

// The real kit, not a mock: it keeps the snapshot it was mounted with (`useState(initialSnapshot)`),
// so what the member sees and what an action writes to must come from that same snapshot (#2509
// review round 4).
const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("./playaos-actions", () => ({
  loadOnboardingSnapshot: vi.fn(),
  searchSheltersInScope: vi.fn(async () => ({ ok: true, data: [] })),
  pendingPayerRequestsInScope: vi.fn(async () => ({ ok: true, data: [] })),
}));
vi.mock("../documents/actions", () => ({
  getDocumentDownloadUrl: vi.fn(),
  getSignedCopyUrl: vi.fn(),
  signDocument: vi.fn(),
}));
vi.mock("./actions", () => ({
  createRvShelterAndMarkWizardDone: vi.fn(),
  createShelterAndMarkWizardDone: vi.fn(),
  markShelterWizardDone: vi.fn(),
  requestJoinShelter: vi.fn(),
  requestPayerShelter: vi.fn(),
  resolvePendingPayerRequests: vi.fn(),
  searchMembers: vi.fn(),
  setAttendanceResponse: vi.fn(async () => ({ success: true, data: undefined })),
  skipPasswordGate: vi.fn(),
  updateRequiredFields: vi.fn(),
}));

const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";

function attendanceSnapshot(eventId: string, campName: string): MemberBootstrap {
  return {
    year: 2031,
    eventId,
    profile: {
      id: "self",
      name: "Test Member",
      email: "test@example.com",
      role: "member",
      firstName: "Test",
      lastName: "Member",
      onboardingPasswordDone: true,
    },
    campYear: { attendanceResponse: null, transportMode: null, shelterWizardDone: false, campName },
    confirmedShelterAssignment: null,
    unsignedDocuments: [],
    gates: {
      year: 2031,
      eventId,
      nextGate: "attendance",
      remainingCount: 1,
      totalCount: 5,
      steps: [{ id: "attendance", status: "pending", skippable: false, requirements: [] }],
    },
  } as unknown as MemberBootstrap;
}

const A = attendanceSnapshot(EVENT_A, "A");
const B = attendanceSnapshot(EVENT_B, "B");

beforeEach(() => {
  vi.mocked(setAttendanceResponse).mockClear();
  vi.mocked(loadOnboardingSnapshot).mockReset();
});

function gate(snapshot: MemberBootstrap) {
  return <PlayaosOnboarding snapshot={snapshot} header={null} accountSettingsUrl="https://auth.example/settings" />;
}

it("writes to the event the kit shows when the prop changes under it, never A's form to B", async () => {
  // A retained layout re-renders the same instance with B's snapshot; the kit still shows A.
  vi.mocked(loadOnboardingSnapshot).mockResolvedValue({ ok: true, data: A });
  const { rerender } = render(gate(A));
  rerender(gate(B));
  fireEvent.click(screen.getByRole("button", { name: /attending!/i }));
  await waitFor(() => expect(setAttendanceResponse).toHaveBeenCalledOnce());
  expect(setAttendanceResponse).toHaveBeenCalledWith("attending", { year: 2031, eventId: EVENT_A });
  await waitFor(() => expect(loadOnboardingSnapshot).toHaveBeenCalled());
  expect(loadOnboardingSnapshot).toHaveBeenCalledWith({ year: 2031, eventId: EVENT_A });
});

it("remounts for B when keyed on the scope, and then writes B's form to B", async () => {
  vi.mocked(loadOnboardingSnapshot).mockResolvedValue({ ok: true, data: B });
  const keyed = (snapshot: MemberBootstrap) => (
    <PlayaosOnboarding
      key={onboardingScopeKey(snapshot)}
      snapshot={snapshot}
      header={null}
      accountSettingsUrl="https://auth.example/settings"
    />
  );
  const { rerender } = render(keyed(A));
  rerender(keyed(B));
  fireEvent.click(screen.getByRole("button", { name: /attending!/i }));
  await waitFor(() => expect(setAttendanceResponse).toHaveBeenCalledOnce());
  expect(setAttendanceResponse).toHaveBeenCalledWith("attending", { year: 2031, eventId: EVENT_B });
});

it("keys the same scope the same way and distinct scopes apart", () => {
  expect(onboardingScopeKey(A)).toBe(onboardingScopeKey(attendanceSnapshot(EVENT_A, "A again")));
  expect(onboardingScopeKey(A)).not.toBe(onboardingScopeKey(B));
  expect(onboardingScopeKey({ ...A, eventId: null })).not.toBe(onboardingScopeKey(A));
});
