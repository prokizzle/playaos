import type { MemberBootstrap } from "@playaos/api-client";
import { MemberOnboarding } from "@playaos/ui-kit";
import { render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { signDocument } from "../documents/actions";
import { loadOnboardingSnapshot } from "./playaos-actions";
import { PlayaosOnboarding } from "./playaos-onboarding";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@playaos/ui-kit", () => ({ MemberOnboarding: vi.fn(() => <span>Shared onboarding</span>) }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("./playaos-actions", () => ({ loadOnboardingSnapshot: vi.fn() }));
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
  const snapshot = { gates: { nextGate: "documents" } } as MemberBootstrap;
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
  expect(props?.loadSnapshot).toBe(loadOnboardingSnapshot);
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
