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
  replayError?: Error;
  patchOk?: boolean;
  claimRows?: unknown[];
  completionRows?: unknown[];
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
      if ((init.headers as Record<string, string>)?.Prefer === "return=representation") {
        const body = JSON.parse(String(init.body));
        return new Response(JSON.stringify(body.processing_status === "processed" ? opts.completionRows ?? [{ payload: body.payload }] : opts.claimRows ?? [{ payload: body.payload }]), { status: 200 });
      }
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
      if (opts.replayError) throw opts.replayError;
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
  return calls.find((c) => c.url.includes("/rest/v1/webhook_logs") && c.init?.method === "PATCH" && JSON.parse(String(c.init.body)).processing_status != null && JSON.parse(String(c.init.body)).processing_status !== "pending");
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
    expect(JSON.parse(String(replay?.init?.body))).toMatchObject(PAYLOAD);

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

describe("version-bound admin replay", () => {
  it("never processes a stale message using a new payer payload", async () => {
    const { calls } = stubFetch({ logRows: [{ org_id: ORG, processing_status: "pending", payload: { ...PAYLOAD, playaos_replay_version: 2, playaos_replay_state: "queued" } }] });
    await processGivebutterReplayMessage({ orgId: ORG, webhookLogId: LOG, replayVersion: 1 });
    expect(replayCall(calls)).toBeUndefined(); expect(patchCall(calls)).toBeUndefined();
  });
  it("completed/version-released queue duplicates never reprocess", async () => {
    const { calls } = stubFetch({ logRows: [{ org_id: ORG, processing_status: "processed", payload: { ...PAYLOAD, playaos_replay_version: 1, playaos_replay_state: "completed" } }] });
    await processGivebutterReplayMessage({ orgId: ORG, webhookLogId: LOG, replayVersion: 1 });
    expect(replayCall(calls)).toBeUndefined();
  });
  it("completion can only update the queued version that was replayed", async () => {
    const { calls } = stubFetch({ logRows: [{ org_id: ORG, processing_status: "pending", payload: { ...PAYLOAD, playaos_replay_version: 3, playaos_replay_state: "queued" } }] });
    await processGivebutterReplayMessage({ orgId: ORG, webhookLogId: LOG, replayVersion: 3 });
    const completion = patchCall(calls);
    expect(new URL(completion?.url ?? "").searchParams.get("payload->>playaos_replay_version")).toBe("eq.3");
    expect(new URL(completion?.url ?? "").searchParams.get("payload->>playaos_replay_state")).toBe("eq.queued");
    expect(JSON.parse(String(completion?.init?.body)).payload.playaos_replay_state).toBe("completed");
  });

});

it("legacy replay cannot POST if admin claims the log between GET and atomic claim", async () => {
  const { calls } = stubFetch({ claimRows: [] });
  await processGivebutterReplayMessage({ orgId: ORG, webhookLogId: LOG, replayClaimId: "old-message" });
  expect(replayCall(calls)).toBeUndefined(); expect(patchCall(calls)).toBeUndefined();
});
it("legacy replay claims atomically before POST and completes only that version", async () => {
  const { calls } = stubFetch({});
  await processGivebutterReplayMessage({ orgId: ORG, webhookLogId: LOG, replayClaimId: "message-1" });
  const claim = calls.find((call) => call.init?.method === "PATCH" && (call.init.headers as Record<string, string>)?.Prefer === "return=representation");
  expect(claim).toBeDefined(); expect(calls.indexOf(claim as typeof calls[number])).toBeLessThan(calls.indexOf(replayCall(calls) as typeof calls[number]));
  expect(new URL(claim?.url ?? "").searchParams.get("payload->>playaos_replay_version")).toBe("is.null");
  expect(new URL(patchCall(calls)?.url ?? "").searchParams.get("payload->>playaos_replay_version")).toBe("eq.1");
});
it("legacy natural retries use their claimed immutable version without re-claim", async () => {
  const { calls } = stubFetch({ logRows: [{ org_id: ORG, processing_status: "failed", payload: { ...PAYLOAD, playaos_replay_version: 5, playaos_replay_state: "queued", playaos_replay_claim_id: "message-1" } }] });
  await processGivebutterReplayMessage({ orgId: ORG, webhookLogId: LOG, replayClaimId: "message-1" });
  expect(replayCall(calls)).toBeDefined(); expect(new URL(patchCall(calls)?.url ?? "").searchParams.get("payload->>playaos_replay_version")).toBe("eq.5");
});
it("old legacy message cannot resume newly matched admin version", async () => {
  const { calls } = stubFetch({ logRows: [{ org_id: ORG, processing_status: "pending", payload: { ...PAYLOAD, playaos_replay_version: 6, playaos_replay_state: "queued", playaos_replay_claim_id: null } }] });
  await processGivebutterReplayMessage({ orgId: ORG, webhookLogId: LOG, replayClaimId: "message-1" }); expect(replayCall(calls)).toBeUndefined();
});

it("allows only one dispatcher while a versioned webhook request is still pending", async () => {
  let payload: Record<string, unknown> = { ...PAYLOAD, playaos_replay_version: 8, playaos_replay_state: "queued" };
  let finishPost: () => void = () => {};
  let startedPost: () => void = () => {};
  const started = new Promise<void>((resolve) => { startedPost = resolve; });
  const pending = new Promise<void>((resolve) => { finishPost = resolve; });
  let posts = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes("webhook_logs")) {
      if (init?.method === "PATCH") {
        const params = new URL(url).searchParams;
        const expected = params.get("payload->>playaos_replay_dispatch_id");
        const matches = expected == null || (expected === "is.null" ? payload.playaos_replay_dispatch_id == null : expected === `eq.${payload.playaos_replay_dispatch_id}`);
        if (!matches) return new Response("[]");
        payload = JSON.parse(String(init.body)).payload;
        return new Response(JSON.stringify([{ payload }]));
      }
      return new Response(JSON.stringify([{ org_id: ORG, processing_status: "pending", payload }]));
    }
    if (url.includes("get_givebutter_webhook_secret")) return new Response(JSON.stringify(SECRET));
    if (url.includes("organizations")) return new Response(JSON.stringify([{ slug: SLUG }]));
    posts++; startedPost(); await pending; return new Response("{}");
  }));
  const message = { orgId: ORG, webhookLogId: LOG, replayVersion: 8 };
  const first = processGivebutterReplayMessage(message);
  await started;
  const second = processGivebutterReplayMessage(message).catch((error: Error) => error);
  await Promise.resolve(); await Promise.resolve();
  finishPost();
  await first;
  expect(await second).toBeInstanceOf(Error);
  expect(posts).toBe(1);
});

it("failed webhook I/O releases its dispatch lease for natural retries", async () => {
  const { calls } = stubFetch({ replayOk: false, logRows: [{ org_id: ORG, processing_status: "pending", payload: { ...PAYLOAD, playaos_replay_version: 4, playaos_replay_state: "queued" } }] });
  await expect(processGivebutterReplayMessage({ orgId: ORG, webhookLogId: LOG, replayVersion: 4 })).rejects.toThrow("Replay failed");
  const release = calls.filter((call) => call.init?.method === "PATCH").at(-1);
  expect(JSON.parse(String(release?.init?.body)).payload).toMatchObject({ playaos_replay_state: "queued", playaos_replay_dispatch_id: null, playaos_replay_dispatch_until: null });
  expect(new URL(release?.url ?? "").searchParams.get("payload->>playaos_replay_dispatch_id")).toMatch(/^eq\./);
});
it("expired worker leases can be claimed again after a crash", async () => {
  const { calls } = stubFetch({ logRows: [{ org_id: ORG, processing_status: "pending", payload: { ...PAYLOAD, playaos_replay_version: 4, playaos_replay_state: "queued", playaos_replay_dispatch_id: "crashed", playaos_replay_dispatch_until: new Date(Date.now() - 1).toISOString() } }] });
  await processGivebutterReplayMessage({ orgId: ORG, webhookLogId: LOG, replayVersion: 4 });
  expect(replayCall(calls)).toBeDefined();
  const claim = calls.find((call) => call.init?.method === "PATCH");
  expect(new URL(claim?.url ?? "").searchParams.get("payload->>playaos_replay_dispatch_id")).toBe("eq.crashed");
});
it("zero-row completion is an error rather than silently acknowledging the source", async () => {
  stubFetch({ completionRows: [], logRows: [{ org_id: ORG, processing_status: "pending", payload: { ...PAYLOAD, playaos_replay_version: 4, playaos_replay_state: "queued" } }] });
  await expect(processGivebutterReplayMessage({ orgId: ORG, webhookLogId: LOG, replayVersion: 4 })).rejects.toThrow("failed to mark");
});

it("ambiguous POST timeout keeps retries busy until receiver expiry", async () => {
  const payload = { ...PAYLOAD, playaos_replay_version: 4, playaos_replay_state: "queued" };
  const { calls } = stubFetch({ replayError: new DOMException("Timed out", "TimeoutError"), logRows: [{ org_id: ORG, processing_status: "pending", payload }] });
  const message = { orgId: ORG, webhookLogId: LOG, replayVersion: 4 };
  await expect(processGivebutterReplayMessage(message)).rejects.toThrow("Timed out");
  const patches = calls.filter((call) => call.init?.method === "PATCH");
  expect(patches).toHaveLength(1);
  const leased = JSON.parse(String(patches[0].init?.body)).payload;
  expect(Date.parse(leased.playaos_replay_dispatch_until) - Date.now()).toBeGreaterThan(300_000);
  stubFetch({ logRows: [{ org_id: ORG, processing_status: "pending", payload: leased }] });
  await expect(processGivebutterReplayMessage(message)).rejects.toThrow("already in progress");
  leased.playaos_replay_dispatch_until = new Date(Date.now() - 1).toISOString();
  const recovered = stubFetch({ logRows: [{ org_id: ORG, processing_status: "pending", payload: leased }] });
  await processGivebutterReplayMessage(message);
  expect(replayCall(recovered.calls)).toBeDefined();
});
