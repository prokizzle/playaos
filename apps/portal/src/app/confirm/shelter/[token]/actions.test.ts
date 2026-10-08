import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ headers: vi.fn(), org: vi.fn(), decide: vi.fn(), invalidate: vi.fn() }));
vi.mock("next/headers", () => ({ headers: mocks.headers }));
vi.mock("@playa-os/portal-auth", () => ({ resolveOrgFromHost: mocks.org }));
vi.mock("@playa-os/portal-data/shelters/social", () => ({
  decideShelterJoin: mocks.decide,
  ShelterSocialError: class extends Error {},
}));
vi.mock("@playa-os/portal-infra/cache", () => ({ invalidate: { memberShelter: mocks.invalidate } }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn() }));

import { decideRequest } from "./actions";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.headers.mockResolvedValue(new Headers({ host: "camp.playaos.app" }));
  mocks.org.mockResolvedValue({ id: "camp-id" });
  mocks.decide.mockResolvedValue({ success: true, status: "confirmed" });
});
it("binds signed decision to request host without requiring a session", async () => {
  expect((await decideRequest("signed", true)).success).toBe(true);
  expect(mocks.org).toHaveBeenCalledWith("camp.playaos.app");
  expect(mocks.decide).toHaveBeenCalledWith({ orgId: "camp-id", token: "signed", approved: true });
  expect(mocks.invalidate).toHaveBeenCalled();
});
it("rejects unknown host before consuming signed capability", async () => {
  mocks.org.mockResolvedValue(null);
  expect((await decideRequest("signed", true)).success).toBe(false);
  expect(mocks.decide).not.toHaveBeenCalled();
});
it("rejects malformed token before resolving camp", async () => {
  expect((await decideRequest("", true)).success).toBe(false);
  expect(mocks.org).not.toHaveBeenCalled();
});
