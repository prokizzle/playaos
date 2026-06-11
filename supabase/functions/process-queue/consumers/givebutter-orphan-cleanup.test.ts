// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { processGivebutterOrphanCleanupMessage } from "./givebutter-orphan-cleanup";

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

function stubFetch(opts: { paymentRows?: unknown[]; paymentsStatus?: number; sendStatus?: number }) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.includes("/rest/v1/payments")) {
      return new Response(JSON.stringify(opts.paymentRows ?? [{ id: "p1" }]), { status: opts.paymentsStatus ?? 200 });
    }
    if (url.includes("/rest/v1/rpc/pgmq_send")) {
      return new Response(JSON.stringify([1]), { status: opts.sendStatus ?? 200 });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, calls };
}

const sendCall = (calls: Array<{ url: string; init?: RequestInit }>) =>
  calls.find((c) => c.url.includes("/rest/v1/rpc/pgmq_send"));

describe("processGivebutterOrphanCleanupMessage", () => {
  it("enqueues a conforming refund payload when the payment now exists", async () => {
    const { calls } = stubFetch({ paymentRows: [{ id: "p1" }] });
    await processGivebutterOrphanCleanupMessage({ transactionId: TXN, orgId: ORG, retryCount: 1 });

    const send = sendCall(calls);
    expect(send).toBeDefined();
    const body = JSON.parse(send?.init?.body as string);
    expect(body.queue_name).toBe("playaos_givebutter_refund_queue");
    // Must match GivebutterRefundPayload: type + transactionId + orgId + retryCount.
    expect(body.message).toEqual({ type: "givebutter_refund", transactionId: TXN, orgId: ORG, retryCount: 0 });
  });

  it("throws (no enqueue) when the payment still does not exist", async () => {
    const { calls } = stubFetch({ paymentRows: [] });
    await expect(processGivebutterOrphanCleanupMessage({ transactionId: TXN, orgId: ORG, retryCount: 0 })).rejects.toThrow(
      /still unresolved/,
    );
    expect(sendCall(calls)).toBeUndefined();
  });

  it("throws when the payments query fails", async () => {
    stubFetch({ paymentsStatus: 500 });
    await expect(
      processGivebutterOrphanCleanupMessage({ transactionId: TXN, orgId: ORG, retryCount: 0 }),
    ).rejects.toThrow(/Failed to query payments/);
  });

  it("throws on invalid orgId before any fetch", async () => {
    const { fetchMock } = stubFetch({});
    await expect(
      processGivebutterOrphanCleanupMessage({ transactionId: TXN, orgId: "nope", retryCount: 0 }),
    ).rejects.toThrow(/Invalid orgId/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
