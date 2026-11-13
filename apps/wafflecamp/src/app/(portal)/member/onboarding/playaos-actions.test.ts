import { beforeEach, expect, it, vi } from "vitest";

const { getOnboarding, selection } = vi.hoisted(() => ({ getOnboarding: vi.fn(), selection: vi.fn() }));
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: async () => ({ domains: { memberPortal: { getOnboarding } } }),
}));
vi.mock("@/lib/playaos/flag", () => ({ resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: selection }));
const { search, pending } = vi.hoisted(() => ({ search: vi.fn(), pending: vi.fn() }));
vi.mock("./actions", () => ({ searchShelters: search, getPendingPayerRequests: pending }));

import { StaleScopeError } from "@/lib/playaos/onboarding-rendered-scope";

import { loadOnboardingSnapshot, pendingPayerRequestsInScope, searchSheltersInScope } from "./playaos-actions";

const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  getOnboarding.mockReset().mockImplementation(async (scope?: { eventId: string }) => ({
    year: 2027,
    eventId: scope?.eventId ?? null,
    gates: { year: 2027, eventId: scope?.eventId ?? null },
  }));
  selection.mockReset();
});

it("reloads the event the page rendered, not the event the cookie selects since (playa-0i3qp.11.109)", async () => {
  selection.mockResolvedValue({ kind: "event", eventId: EVENT_B, source: "cookie", year: 2027 });
  const result = await loadOnboardingSnapshot({ year: 2027, eventId: EVENT_A });
  expect(getOnboarding).toHaveBeenCalledWith({ eventId: EVENT_A, year: 2027 });
  expect(result).toMatchObject({ ok: true, data: { eventId: EVENT_A } });
  expect(selection).not.toHaveBeenCalled();
});

it("reloads the configured camp year for an annual page", async () => {
  await loadOnboardingSnapshot({ year: 2027 });
  expect(getOnboarding).toHaveBeenCalledWith(undefined);
});

it("answers a reload whose rendered scope no longer resolves with a result, not a redacted throw", async () => {
  const stale = { ok: false, reason: "stale_scope" };
  await expect(loadOnboardingSnapshot({ year: 2028 })).resolves.toEqual(stale);
  await expect(loadOnboardingSnapshot(undefined)).resolves.toEqual(stale);
});

it("still throws an unexpected reload failure", async () => {
  getOnboarding.mockRejectedValueOnce(new Error("API down"));
  await expect(loadOnboardingSnapshot({ year: 2027 })).rejects.toThrow("API down");
});

it("returns the kit's scoped shelter reads as results, stale included", async () => {
  const rendered = { year: 2027, eventId: EVENT_A };
  search.mockResolvedValueOnce([{ id: "s-1" }]).mockRejectedValueOnce(new StaleScopeError());
  pending.mockRejectedValueOnce(new StaleScopeError()).mockRejectedValueOnce(new Error("Query failed"));
  await expect(searchSheltersInScope("tent", rendered)).resolves.toEqual({ ok: true, data: [{ id: "s-1" }] });
  expect(search).toHaveBeenCalledWith("tent", rendered);
  await expect(searchSheltersInScope("tent", rendered)).resolves.toEqual({ ok: false, reason: "stale_scope" });
  await expect(pendingPayerRequestsInScope(rendered)).resolves.toEqual({ ok: false, reason: "stale_scope" });
  await expect(pendingPayerRequestsInScope(rendered)).rejects.toThrow("Query failed");
});
