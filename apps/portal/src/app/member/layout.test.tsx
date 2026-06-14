import { AuthError } from "@playa-os/portal-infra/errors/errors";
import { describe, expect, it, vi } from "vitest";

const redirectMock = vi.hoisted(() =>
  vi.fn((href: string) => {
    throw new Error(`redirect:${href}`);
  }),
);
const requireOrgContextMock = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: requireOrgContextMock,
}));

vi.mock("./documents/actions", () => ({
  signDocument: vi.fn(),
}));

vi.mock("./member-providers", () => ({
  MemberProviders: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock("./onboarding/actions", () => ({
  createRvShelterAndMarkWizardDone: vi.fn(),
  createShelterAndMarkWizardDone: vi.fn(),
  markShelterWizardDone: vi.fn(),
  requestShelterJoin: vi.fn(),
  setAttendanceResponse: vi.fn(),
  setPasswordAndMarkDone: vi.fn(),
  skipPasswordGate: vi.fn(),
  updateRequiredFields: vi.fn(),
}));

import MemberLayout from "./layout";

describe("MemberLayout", () => {
  it("redirects signed-in users without a camp profile to no-access", async () => {
    requireOrgContextMock.mockRejectedValueOnce(AuthError.profileNotFound());

    await expect(MemberLayout({ children: <div /> })).rejects.toThrow("redirect:/no-access");

    expect(redirectMock).toHaveBeenCalledWith("/no-access");
  });
});
