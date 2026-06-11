// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { processGivebutterRefundMessage } from "./givebutter-refund";

const ORG = "11111111-1111-4111-8111-111111111111";
const TXN = "txn_abc";
const ENV: Record<string, string | undefined> = {};

beforeEach(() => {
  ENV.SUPABASE_URL = "https://sb.example.co";
  ENV.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
  vi.stubGlobal("Deno", { env: { get: (k: string) => ENV[k] } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function stubFetch(opts: { status?: number; body?: unknown }) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(opts.body ?? { success: true, payment_id: "p1" }), {
      status: opts.status ?? 200,
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, calls };
}

describe("processGivebutterRefundMessage", () => {
  it("calls the apply_givebutter_refund RPC with transaction_id + org_id", async () => {
    const { calls } = stubFetch({ body: { success: true, payment_id: "p1" } });
    await processGivebutterRefundMessage({ transactionId: TXN, orgId: ORG });
    expect(calls[0].url).toBe("https://sb.example.co/rest/v1/rpc/apply_givebutter_refund");
    expect(calls[0].init?.body).toBe(JSON.stringify({ transaction_id: TXN, org_id: ORG }));
  });

  it("throws on a non-2xx RPC response", async () => {
    stubFetch({ status: 500, body: { message: "boom" } });
    await expect(processGivebutterRefundMessage({ transactionId: TXN, orgId: ORG })).rejects.toThrow(/Refund RPC failed: 500/);
  });

  it("throws when the RPC returns 200 with { success: false } (fail closed)", async () => {
    stubFetch({ status: 200, body: { success: false, error: "Payment not found" } });
    await expect(processGivebutterRefundMessage({ transactionId: TXN, orgId: ORG })).rejects.toThrow(/Payment not found/);
  });

  it("throws on invalid orgId before any fetch", async () => {
    const { fetchMock } = stubFetch({});
    await expect(processGivebutterRefundMessage({ transactionId: TXN, orgId: "nope" })).rejects.toThrow(/Invalid orgId/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws when required fields are missing", async () => {
    stubFetch({});
    await expect(processGivebutterRefundMessage({ orgId: ORG })).rejects.toThrow();
  });
});
