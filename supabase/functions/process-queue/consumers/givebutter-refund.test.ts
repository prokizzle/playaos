// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DeferredError } from "../deferral";
import { PAYMENT_NOT_FOUND_RPC_ERROR, processGivebutterRefundMessage } from "./givebutter-refund";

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
    stubFetch({ status: 200, body: { success: false, error: "Something else went wrong" } });
    const failure = processGivebutterRefundMessage({ transactionId: TXN, orgId: ORG });
    await expect(failure).rejects.toThrow(/Something else went wrong/);
    await expect(failure).rejects.not.toBeInstanceOf(DeferredError);
  });

  // PLA-1186: a refund that lands before its payment must wait, not burn retries into the DLQ.
  it("defers (not fails) when the payment has not been recorded yet", async () => {
    stubFetch({ status: 200, body: { success: false, error: PAYMENT_NOT_FOUND_RPC_ERROR } });
    await expect(processGivebutterRefundMessage({ transactionId: TXN, orgId: ORG })).rejects.toBeInstanceOf(
      DeferredError,
    );
  });

  // Guards the string contract with the RPC: if the SQL message changes, deferral silently stops.
  // Reads whichever migration defines the function last, so a future redefinition is checked too.
  it("matches the not-found message the refund RPC actually returns", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const dir = new URL("../../../migrations/", import.meta.url);
    const definitions = readdirSync(dir)
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .map((name) => readFileSync(new URL(name, dir), "utf8"))
      .filter((sql) => /create or replace function public\.apply_givebutter_refund/i.test(sql));
    expect(definitions.length).toBeGreaterThan(0);
    expect(definitions.at(-1)).toContain(`'error', '${PAYMENT_NOT_FOUND_RPC_ERROR}'`);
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
