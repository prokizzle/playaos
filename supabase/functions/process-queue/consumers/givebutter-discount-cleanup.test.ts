// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { processGivebutterDiscountCleanupMessage } from "./givebutter-discount-cleanup";
const orgId = "11111111-1111-4111-8111-111111111111";
const message = { orgId, campaignId: "42", discountCodeId: "99", retryCount: 0 };
beforeEach(() =>
  vi.stubGlobal("Deno", {
    env: {
      get: (name: string) => ({ SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_ROLE_KEY: "service-key" })[name],
    },
  }),
);
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
it("resolves only the message tenant's credentials and deletes only the requested code", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify("provider-key")))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  await processGivebutterDiscountCleanupMessage(message);
  expect(fetchMock.mock.calls[0][1].body).toBe(JSON.stringify({ p_org_id: orgId }));
  expect(fetchMock.mock.calls[1]).toEqual([
    "https://api.givebutter.com/v1/campaigns/42/discount-codes/99",
    expect.objectContaining({
      method: "DELETE",
      headers: expect.objectContaining({ Authorization: "Bearer provider-key" }),
    }),
  ]);
});
it("treats provider 404 as completed and retries provider failures", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify("provider-key")))
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", fetchMock);
  await expect(processGivebutterDiscountCleanupMessage(message)).resolves.toBeUndefined();
  fetchMock
    .mockResolvedValueOnce(new Response(JSON.stringify("provider-key")))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(processGivebutterDiscountCleanupMessage(message)).rejects.toThrow("503");
});
it("rejects path injection before reading any credentials", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  await expect(processGivebutterDiscountCleanupMessage({ ...message, campaignId: "42/../other" })).rejects.toThrow(
    "Invalid",
  );
  expect(fetchMock).not.toHaveBeenCalled();
});
it("processes an event code's job the same way and names the event in a failure (playa-0i3qp.11.4.12)", async () => {
  const eventId = "22222222-2222-4222-8222-222222222222";
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify("provider-key")))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal("fetch", fetchMock);
  await expect(processGivebutterDiscountCleanupMessage({ ...message, eventId })).rejects.toThrow(
    `503 (event ${eventId})`,
  );
  expect(fetchMock.mock.calls[1][0]).toBe("https://api.givebutter.com/v1/campaigns/42/discount-codes/99");
});
it("processes a legacy job without eventId by campaign and code id alone", async () => {
  const fetchMock = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify("provider-key")))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetchMock);
  await expect(processGivebutterDiscountCleanupMessage(message)).resolves.toBeUndefined();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1][0]).toBe("https://api.givebutter.com/v1/campaigns/42/discount-codes/99");
});
it("rejects a malformed eventId before reading any credentials", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  await expect(processGivebutterDiscountCleanupMessage({ ...message, eventId: "not-a-uuid" })).rejects.toThrow(
    "Invalid",
  );
  expect(fetchMock).not.toHaveBeenCalled();
});
