import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ auth: vi.fn(), promote: vi.fn(), invalidate: vi.fn(), resolve: vi.fn() }));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: m.auth }));
vi.mock("@playa-os/portal-data/members/accounts-promote-to-active", () => ({ promoteToActive: m.promote }));
vi.mock("@playa-os/portal-infra/cache", () => ({
  invalidate: { adminProfiles: m.invalidate, adminAccounts: m.invalidate },
}));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: m.resolve }));
vi.mock("@/lib/delegated-event-scope", () => ({
  delegatedScopeActor: (ctx: Record<string, unknown>, delegated: boolean) => ({ ...ctx, delegated }),
}));

import { promoteToActive } from "./promote-to-active";

const EVENT = { id: "event-1", name: "Burn" };

beforeEach(() => {
  vi.clearAllMocks();
  m.auth.mockResolvedValue({ orgId: "org", profileId: "admin", role: "admin" });
  m.resolve.mockResolvedValue({ kind: "event", event: EVENT, year: 2041 });
  m.promote.mockResolvedValue({ promoted: 1 });
});
it("re-authorizes the rendered scope token and promotes into that event (playa-0i3qp.11.5.3)", async () => {
  expect(await promoteToActive("event-1", ["profile"])).toEqual({ promoted: 1 });
  // Default write access, literal options object: an archived event is EventReadOnlyError.
  expect(m.resolve).toHaveBeenCalledWith(
    { orgId: "org", profileId: "admin", role: "admin", delegated: true },
    "event-1",
    "manage",
    {},
  );
  expect(m.promote).toHaveBeenCalledWith("org", ["profile"], { eventId: "event-1", year: 2041 });
  expect(m.invalidate).toHaveBeenCalledTimes(2);
});
it("promotes on the annual path with the rendered year", async () => {
  m.resolve.mockResolvedValue({ kind: "annual", year: 2041 });
  await promoteToActive("annual:2041", ["profile"]);
  expect(m.promote).toHaveBeenCalledWith("org", ["profile"], { year: 2041 });
});
it("refuses a stale or forged token before promoting", async () => {
  m.resolve.mockRejectedValue(new Error("Event scope is no longer current"));
  await expect(promoteToActive("annual:2040", ["profile"])).rejects.toThrow("no longer current");
  expect(m.promote).not.toHaveBeenCalled();
  expect(m.invalidate).not.toHaveBeenCalled();
});
it("propagates promotion failure without reporting success", async () => {
  m.promote.mockRejectedValue(new Error("several events"));
  await expect(promoteToActive("event-1", ["profile"])).rejects.toThrow("several events");
  expect(m.invalidate).not.toHaveBeenCalled();
});
