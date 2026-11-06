import { afterEach, describe, expect, it, vi } from "vitest";

import { createClient } from "./index";

afterEach(() => vi.unstubAllGlobals());

const EVENT_ID = "22222222-2222-4222-8222-222222222222";

function stubFetch(body: unknown = {}) {
  const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify(body)));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const client = () => createClient({ baseUrl: "https://api.example", apiKey: "pk_test", memberToken: "member" });
const url = (fetchMock: ReturnType<typeof vi.fn>) => fetchMock.mock.calls[0]?.[0] as string;
const body = (fetchMock: ReturnType<typeof vi.fn>) =>
  JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body as string);

describe("finance configuration scope (ADR-132)", () => {
  it.each([
    ["admin", "/admin/camp-settings"],
    ["widgets", "/admin/givebutter-widgets"],
    ["catalog", "/admin/givebutter-catalog"],
  ] as const)("campSettings.%s reads an explicit event", async (method, path) => {
    const fetchMock = stubFetch();
    await client().campSettings[method]({ eventId: EVENT_ID });
    expect(url(fetchMock)).toBe(`https://api.example/api/v1${path}?eventId=${EVENT_ID}`);
  });

  it("keeps the unscoped read and the legacy `{ signal }` first argument", async () => {
    const fetchMock = stubFetch();
    const controller = new AbortController();
    await client().campSettings.admin({ signal: controller.signal });
    expect(url(fetchMock)).toBe("https://api.example/api/v1/admin/camp-settings");
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ signal: controller.signal });
  });

  it("sends the scope in scoped write payloads", async () => {
    const fetchMock = stubFetch({ success: true });
    await client().campSettings.update({
      action: "fee_tier",
      id: "t",
      displayName: "RV",
      amount: 1,
      eventId: EVENT_ID,
    });
    expect(body(fetchMock)).toMatchObject({ action: "fee_tier", eventId: EVENT_ID });
  });

  it("sends the scope in finance operations", async () => {
    const fetchMock = stubFetch({ success: true });
    await client().payments.adminOperation({ action: "nudge", memberIds: ["m"], year: 2030 });
    expect(url(fetchMock)).toBe("https://api.example/api/v1/admin/payments/operations");
    expect(body(fetchMock)).toEqual({ action: "nudge", memberIds: ["m"], year: 2030 });
  });
});
