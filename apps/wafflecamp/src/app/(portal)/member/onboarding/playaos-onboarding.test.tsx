import type { MemberBootstrap } from "@playaos/api-client";
import { MemberOnboarding } from "@playaos/ui-kit";
import { render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { signDocument } from "../documents/actions";
import * as onboardingActions from "./actions";
import { loadOnboardingSnapshot, pendingPayerRequestsInScope, searchSheltersInScope } from "./playaos-actions";
import { PlayaosOnboarding } from "./playaos-onboarding";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@playaos/ui-kit", () => ({ MemberOnboarding: vi.fn(() => <span>Shared onboarding</span>) }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("./playaos-actions", () => ({
  loadOnboardingSnapshot: vi.fn(async () => ({ ok: true, data: {} })),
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
  getPendingPayerRequests: vi.fn(),
  markShelterWizardDone: vi.fn(),
  requestJoinShelter: vi.fn(),
  requestPayerShelter: vi.fn(),
  resolvePendingPayerRequests: vi.fn(),
  searchMembers: vi.fn(),
  searchShelters: vi.fn(),
  setAttendanceResponse: vi.fn(),
  skipPasswordGate: vi.fn(),
  updateRequiredFields: vi.fn(),
}));
afterEach(() => vi.unstubAllGlobals());
it("passes API progress unchanged to the kit and supplies only camp presentation and actions", () => {
  const snapshot = { year: 2027, eventId: null, gates: { nextGate: "documents" } } as MemberBootstrap;
  const header = <span>Camp menu</span>;
  const readyContent = <span>Full portal</span>;
  render(
    <PlayaosOnboarding
      snapshot={snapshot}
      header={header}
      readyContent={readyContent}
      accountSettingsUrl="https://auth.example/settings"
    />,
  );
  const props = vi.mocked(MemberOnboarding).mock.calls.at(-1)?.[0];
  expect(props?.initialSnapshot).toBe(snapshot);
  void props?.loadSnapshot();
  expect(loadOnboardingSnapshot).toHaveBeenCalledWith({ year: 2027 });
  expect(props?.header).toBe(header);
  expect(props?.readyContent).toBe(readyContent);
  expect(props?.appearance?.campName).toBe("Waffles & House");
  expect(props?.actions.signDocument).toBeTypeOf("function");
  expect(props?.actions.getSignedCopyUrl).toBeTypeOf("function");
  props?.onReady?.();
  expect(refresh).toHaveBeenCalledOnce();
});

it("signs for the event the kit is showing, even after a refresh into another event (#2364 review)", async () => {
  const first = "11111111-1111-4111-8111-111111111111";
  const refreshed = "22222222-2222-4222-8222-222222222222";
  const snapshot = { gates: { nextGate: "documents" }, eventId: first } as MemberBootstrap;
  render(<PlayaosOnboarding snapshot={snapshot} header={null} readyContent={null} accountSettingsUrl="" />);
  const props = vi.mocked(MemberOnboarding).mock.calls.at(-1)?.[0];
  // The kit reloaded into another event; it passes that event, and the host must not use its own.
  await props?.actions.signDocument("doc-1", "data:image/png;base64,aA==", "Ada Member", { eventId: refreshed });
  expect(signDocument).toHaveBeenCalledWith("doc-1", "data:image/png;base64,aA==", "Ada Member", refreshed);
  await props?.actions.signDocument("doc-1", "data:image/png;base64,aA==", "Ada Member", { eventId: null });
  expect(signDocument).toHaveBeenLastCalledWith("doc-1", "data:image/png;base64,aA==", "Ada Member", null);
});

it("supplies authenticated host-specific name generation to the portable kit", async () => {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ name: "Dust Haven" }) });
  vi.stubGlobal("fetch", fetchMock);
  render(
    <PlayaosOnboarding
      snapshot={{ gates: { nextGate: "shelter" } } as MemberBootstrap}
      header={null}
      accountSettingsUrl="https://auth.example/settings"
    />,
  );
  const generate = vi.mocked(MemberOnboarding).mock.calls.at(-1)?.[0].actions.shelter.generateShelterName;
  expect(await generate?.({ shelterType: "tent", firstName: "Camper" })).toEqual({
    success: true,
    data: { name: "Dust Haven" },
  });
  expect(fetchMock).toHaveBeenCalledWith(
    "/api/member/shelter/generate-name",
    expect.objectContaining({ method: "POST" }),
  );
});

it("binds the scope this page rendered into every gate action and the reload (playa-0i3qp.11.109)", async () => {
  const eventId = "33333333-3333-4333-8333-333333333333";
  const scope = { year: 2028, eventId };
  const snapshot = { year: 2028, eventId, gates: { nextGate: "shelter" } } as MemberBootstrap;
  render(<PlayaosOnboarding snapshot={snapshot} header={null} accountSettingsUrl="" />);
  const props = vi.mocked(MemberOnboarding).mock.calls.at(-1)?.[0];
  const shelter = props?.actions.shelter;
  const decisions = [{ assignmentId: "a-1", approved: true }];
  const tent = { name: "Home", shelter_type: "tent", max_occupants: 2 };

  await props?.loadSnapshot();
  await props?.actions.setAttendanceResponse("attending");
  await shelter?.markShelterWizardDone();
  await shelter?.createShelterAndMarkWizardDone(tent);
  await shelter?.searchShelters("tent");
  await shelter?.requestJoinShelter("shelter-1");
  await shelter?.requestPayerShelter("payer-1");
  await shelter?.getPendingPayerRequests();
  await shelter?.resolvePendingPayerRequests("shelter-1", decisions);

  expect(loadOnboardingSnapshot).toHaveBeenLastCalledWith(scope);
  expect(onboardingActions.setAttendanceResponse).toHaveBeenLastCalledWith("attending", scope);
  expect(onboardingActions.markShelterWizardDone).toHaveBeenLastCalledWith(scope);
  expect(onboardingActions.createShelterAndMarkWizardDone).toHaveBeenLastCalledWith(tent, scope);
  expect(searchSheltersInScope).toHaveBeenLastCalledWith("tent", scope);
  expect(onboardingActions.requestJoinShelter).toHaveBeenLastCalledWith("shelter-1", scope);
  expect(onboardingActions.requestPayerShelter).toHaveBeenLastCalledWith("payer-1", scope);
  expect(pendingPayerRequestsInScope).toHaveBeenLastCalledWith(scope);
  expect(onboardingActions.resolvePendingPayerRequests).toHaveBeenLastCalledWith("shelter-1", decisions, scope);
});

it("turns a stale scope result into the reload instruction the kit shows (playa-0i3qp.11.109)", async () => {
  const snapshot = { year: 2027, eventId: null, gates: { nextGate: "shelter" } } as MemberBootstrap;
  render(<PlayaosOnboarding snapshot={snapshot} header={null} accountSettingsUrl="" />);
  const props = vi.mocked(MemberOnboarding).mock.calls.at(-1)?.[0];
  const stale = { ok: false, reason: "stale_scope" } as const;
  vi.mocked(loadOnboardingSnapshot).mockResolvedValueOnce(stale);
  vi.mocked(searchSheltersInScope).mockResolvedValueOnce(stale);
  vi.mocked(pendingPayerRequestsInScope).mockResolvedValueOnce(stale);
  const reload = "This page is out of date. Reload and try again.";
  await expect(props?.loadSnapshot()).rejects.toThrow(reload);
  await expect(props?.actions.shelter.searchShelters("tent")).rejects.toThrow(reload);
  await expect(props?.actions.shelter.getPendingPayerRequests()).rejects.toThrow(reload);
});
