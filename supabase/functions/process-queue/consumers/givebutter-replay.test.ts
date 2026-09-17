// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isValidBaseDomain, isValidOrgSlug, processGivebutterReplayMessage } from "./givebutter-replay";

const ORG = "11111111-1111-4111-8111-111111111111";
const LOG = "22222222-2222-4222-8222-222222222222";
const SECRET = "whsec_org_secret";
const SLUG = "demo-camp";
const PAYLOAD = { id: "txn_1", type: "transaction.succeeded" };

const ENV: Record<string, string | undefined> = {};

beforeEach(() => {
  ENV.SUPABASE_URL = "https://sb.example.co";
  ENV.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
  ENV.NEXT_PUBLIC_BASE_DOMAIN = "playaos.app";
  vi.stubGlobal("Deno", { env: { get: (k: string) => ENV[k] } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Build a fetch stub that routes by URL and records the replay POST. */
function stubFetch(opts: {
  logRows?: unknown[];
  secret?: string | null;
  orgRows?: unknown[];
  replayOk?: boolean;
  patchOk?: boolean;
}) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.includes("/rest/v1/webhook_logs") && (init?.method ?? "GET") === "GET") {
      return new Response(JSON.stringify(opts.logRows ?? [{ payload: PAYLOAD, event_type: "x", org_id: ORG }]), {
        status: 200,
      });
    }
    if (url.includes("/rest/v1/webhook_logs") && init?.method === "PATCH") {
      return new Response(null, { status: opts.patchOk === false ? 500 : 204 });
    }
    // The consumer resolves the webhook secret via the locked-down SECURITY DEFINER
    // RPC (ADR-053), which returns a bare scalar (string or null).
    if (url.includes("/rest/v1/rpc/get_givebutter_webhook_secret")) {
      const value = opts.secret === undefined ? SECRET : opts.secret;
      return new Response(JSON.stringify(value), { status: 200 });
    }
    if (url.includes("/rest/v1/organizations")) {
      return new Response(JSON.stringify(opts.orgRows ?? [{ slug: SLUG }]), { status: 200 });
    }
    if (url.includes("/api/webhooks/givebutter")) {
      return new Response(JSON.stringify({ received: true }), { status: opts.replayOk === false ? 500 : 200 });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return { fetchMock, calls };
}

function replayCall(calls: Array<{ url: string; init?: RequestInit }>) {
  return calls.find((c) => c.url.includes("/api/webhooks/givebutter"));
}

function patchCall(calls: Array<{ url: string; init?: RequestInit }>) {
  return calls.find((c) => c.url.includes("/rest/v1/webhook_logs") && c.init?.method === "PATCH");
}

describe("isValidOrgSlug", () => {
  it("accepts normal camp slugs", () => {
    expect(isValidOrgSlug("demo-camp")).toBe(true);
    expect(isValidOrgSlug("a")).toBe(true);
  });

  it("rejects empty, uppercase, and path-like values", () => {
    expect(isValidOrgSlug("")).toBe(false);
    expect(isValidOrgSlug("Demo")).toBe(false);
    expect(isValidOrgSlug("-bad")).toBe(false);
    expect(isValidOrgSlug("bad-")).toBe(false);
    expect(isValidOrgSlug("has/slash")).toBe(false);
  });
});

describe("isValidBaseDomain", () => {
  it("accepts bare hostnames", () => {
    expect(isValidBaseDomain("playaos.app")).toBe(true);
    expect(isValidBaseDomain("staging.playaos.app")).toBe(true);
  });

  it("rejects userinfo, ports, paths, and schemes", () => {
    expect(isValidBaseDomain("example.com@attacker.invalid")).toBe(false);
    expect(isValidBaseDomain("playaos.app:443")).toBe(false);
    expect(isValidBaseDomain("https://playaos.app")).toBe(false);
    expect(isValidBaseDomain("playaos.app/path")).toBe(false);
    expect(isValidBaseDomain("")).toBe(false);
  });
});

describe("processGivebutterReplayMessage", () => {
  it("POSTs to the camp subdomain without x-org-host (middleware would overwrite it)", async () => {
    // Portal middleware replaces any inbound x-org-host with the request Host
    // (apps/portal/src/middleware.ts). Replaying via a shared PORTAL_URL plus a
    // forged x-org-host therefore resolves the wrong camp. The slug URL is the fix.
    const { calls } = stubFetch({});
    await processGivebutterReplayMessage({ webhookLogId: LOG, orgId: ORG });

    const replay = replayCall(calls);
    expect(replay).toBeDefined();
    expect(replay?.url).toBe(`https://${SLUG}.playaos.app/api/webhooks/givebutter`);
    const headers = replay?.init?.headers as Record<string, string>;
    expect(headers.signature).toBe(SECRET);
    expect(headers["x-org-host"]).toBeUndefined();
    // The service-role key must never be sent to the portal.
    expect(headers.Authorization).toBeUndefined();
    expect(JSON.stringify(headers)).not.toContain("service-role-key");
    expect(replay?.init?.body).toBe(JSON.stringify(PAYLOAD));

    const patch = patchCall(calls);
    expect(patch).toBeDefined();
    expect(JSON.parse(String(patch?.init?.body))).toMatchObject({ processing_status: "processed" });
  });

  it("fails closed when NEXT_PUBLIC_BASE_DOMAIN is missing", async () => {
    delete ENV.NEXT_PUBLIC_BASE_DOMAIN;
    const { fetchMock } = stubFetch({});
    await expect(processGivebutterReplayMessage({ webhookLogId: LOG, orgId: ORG })).rejects.toThrow(
      /BASE_DOMAIN/,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts BASE_DOMAIN when NEXT_PUBLIC_BASE_DOMAIN is unset", async () => {
    delete ENV.NEXT_PUBLIC_BASE_DOMAIN;
    ENV.BASE_DOMAIN = "playaos.app";
    const { calls } = stubFetch({});
    await processGivebutterReplayMessage({ webhookLogId: LOG, orgId: ORG });
    expect(replayCall(calls)?.url).toBe(`https://${SLUG}.playaos.app/api/webhooks/givebutter`);
  });

  it("throws and never posts when the log belongs to another org (cross-tenant)", async () => {
    const { calls } = stubFetch({ logRows: [{ payload: PAYLOAD, event_type: "x", org_id: "99999999-9999-4999-8999-999999999999" }] });
    await expect(processGivebutterReplayMessage({ webhookLogId: LOG, orgId: ORG })).rejects.toThrow(/belongs to org/);
    expect(replayCall(calls)).toBeUndefined();
  });

  it("throws when the org slug is missing or invalid", async () => {
    const { calls } = stubFetch({ orgRows: [{ slug: "Bad_Slug" }] });
    await expect(processGivebutterReplayMessage({ webhookLogId: LOG, orgId: ORG })).rejects.toThrow(/valid org slug/);
    expect(replayCall(calls)).toBeUndefined();
  });

  it("throws when no secret can be resolved (RPC returns null)", async () => {
    const { calls } = stubFetch({ secret: null, orgRows: [{ slug: SLUG }] });
    await expect(processGivebutterReplayMessage({ webhookLogId: LOG, orgId: ORG })).rejects.toThrow(/no webhook secret/);
    expect(replayCall(calls)).toBeUndefined();
  });

  it("throws on a non-2xx replay response", async () => {
    stubFetch({ replayOk: false });
    await expect(processGivebutterReplayMessage({ webhookLogId: LOG, orgId: ORG })).rejects.toThrow(/Replay failed: 500/);
  });

  it("rejects an invalid orgId before any fetch", async () => {
    const { fetchMock } = stubFetch({});
    await expect(processGivebutterReplayMessage({ webhookLogId: LOG, orgId: "not-a-uuid" })).rejects.toThrow(/Invalid orgId/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
