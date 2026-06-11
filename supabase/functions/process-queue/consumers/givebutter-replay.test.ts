// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { processGivebutterReplayMessage } from "./givebutter-replay";

const ORG = "11111111-1111-4111-8111-111111111111";
const LOG = "22222222-2222-4222-8222-222222222222";
const SECRET = "whsec_org_secret";
const SLUG = "demo-camp";
const PAYLOAD = { id: "txn_1", type: "transaction.succeeded" };

const ENV: Record<string, string | undefined> = {};

beforeEach(() => {
  ENV.SUPABASE_URL = "https://sb.example.co";
  ENV.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
  ENV.PORTAL_URL = "https://demo-camp.playaos.app";
  ENV.GIVEBUTTER_WEBHOOK_SECRET = undefined;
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
  integrationRows?: unknown[];
  orgRows?: unknown[];
  replayOk?: boolean;
}) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.includes("/rest/v1/webhook_logs")) {
      return new Response(JSON.stringify(opts.logRows ?? [{ payload: PAYLOAD, event_type: "x", org_id: ORG }]), {
        status: 200,
      });
    }
    if (url.includes("/rest/v1/givebutter_integrations")) {
      return new Response(
        JSON.stringify(opts.integrationRows ?? [{ webhook_secret: SECRET, organizations: { slug: SLUG } }]),
        { status: 200 },
      );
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

describe("processGivebutterReplayMessage", () => {
  it("replays through the verified path: signature=secret, x-org-host=slug, no service-role key", async () => {
    const { calls } = stubFetch({});
    await processGivebutterReplayMessage({ webhookLogId: LOG, orgId: ORG });

    const replay = replayCall(calls);
    expect(replay).toBeDefined();
    expect(replay?.url).toBe("https://demo-camp.playaos.app/api/webhooks/givebutter");
    const headers = replay?.init?.headers as Record<string, string>;
    expect(headers.signature).toBe(SECRET);
    expect(headers["x-org-host"]).toBe(`${SLUG}.playaos.app`);
    // The service-role key must never be sent to the portal.
    expect(headers.Authorization).toBeUndefined();
    expect(JSON.stringify(headers)).not.toContain("service-role-key");
    expect(replay?.init?.body).toBe(JSON.stringify(PAYLOAD));
  });

  it("falls back to the env secret when the org has no active integration row", async () => {
    ENV.GIVEBUTTER_WEBHOOK_SECRET = "whsec_env_fallback";
    const { calls } = stubFetch({ integrationRows: [], orgRows: [{ slug: SLUG }] });
    await processGivebutterReplayMessage({ webhookLogId: LOG, orgId: ORG });

    const headers = replayCall(calls)?.init?.headers as Record<string, string>;
    expect(headers.signature).toBe("whsec_env_fallback");
    expect(headers["x-org-host"]).toBe(`${SLUG}.playaos.app`);
  });

  it("throws and never posts when the log belongs to another org (cross-tenant)", async () => {
    const { calls } = stubFetch({ logRows: [{ payload: PAYLOAD, event_type: "x", org_id: "99999999-9999-4999-8999-999999999999" }] });
    await expect(processGivebutterReplayMessage({ webhookLogId: LOG, orgId: ORG })).rejects.toThrow(/belongs to org/);
    expect(replayCall(calls)).toBeUndefined();
  });

  it("throws when PORTAL_URL is not configured", async () => {
    ENV.PORTAL_URL = undefined;
    stubFetch({});
    await expect(processGivebutterReplayMessage({ webhookLogId: LOG, orgId: ORG })).rejects.toThrow(/PORTAL_URL/);
  });

  it("refuses to send the secret over a non-https PORTAL_URL", async () => {
    ENV.PORTAL_URL = "http://demo-camp.playaos.app";
    const { calls } = stubFetch({});
    await expect(processGivebutterReplayMessage({ webhookLogId: LOG, orgId: ORG })).rejects.toThrow(/https/);
    expect(replayCall(calls)).toBeUndefined();
  });

  it("throws when no secret can be resolved (no integration row, no env secret)", async () => {
    const { calls } = stubFetch({ integrationRows: [], orgRows: [{ slug: SLUG }] });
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
