import { McpServer } from "@modelcontextprotocol/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockListUserCamps = vi.fn();
const mockAbilityFindMany = vi.fn();
const mockProfileFindFirst = vi.fn();
const mockTransition = vi.fn();

vi.mock("@playa-os/db", () => ({
  listUserCamps: (...a: unknown[]) => mockListUserCamps(...a),
  dbAdmin: {
    query: {
      orgAbilities: { findMany: (...a: unknown[]) => mockAbilityFindMany(...a) },
      profiles: { findFirst: (...a: unknown[]) => mockProfileFindFirst(...a) },
    },
  },
  orgAbilities: { orgId: "org_id", role: "role" },
  profiles: { orgId: "org_id", supabaseUserId: "supabase_user_id" },
}));

vi.mock("@playa-os/portal-data/applications/transition", () => ({
  transitionApplicationForOrg: (...a: unknown[]) => mockTransition(...a),
}));

import { __resetAccountWriteLimit, type ToolExtra } from "./account-auth";
import { registerCampWriteTools } from "./camp-write";

type ToolResult = { content: Array<{ text: string }>; isError?: boolean };

function makeServer(): McpServer {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerCampWriteTools(server);
  return server;
}

function callTool(
  server: McpServer,
  name: string,
  args: Record<string, unknown>,
  extra: ToolExtra,
): Promise<ToolResult> {
  const handlers = (
    server as unknown as {
      _registeredTools: Record<string, { handler: (args: unknown, extra: unknown) => Promise<ToolResult> }>;
    }
  )._registeredTools;
  return handlers[name].handler(args, extra);
}

const USER = "11111111-1111-4111-8111-111111111111";
const APP_ID = "22222222-2222-4222-8222-222222222222";
const AUTHED = { http: { authInfo: { scopes: ["public:write"], extra: { supabaseUserId: USER } } } };
const READ_ONLY = { http: { authInfo: { scopes: ["public:read"], extra: { supabaseUserId: USER } } } };

const ADMIN_RULES = [{ action: "manage", subject: "Member" }];

beforeEach(() => {
  vi.clearAllMocks();
  __resetAccountWriteLimit();
  mockListUserCamps.mockResolvedValue({
    camps: [{ orgId: "org-1", name: "Waffles", slug: "waffles", role: "admin" }],
    isPlatformAdmin: false,
  });
  mockAbilityFindMany.mockResolvedValue(ADMIN_RULES);
  mockProfileFindFirst.mockResolvedValue({ id: "profile-actor-1" });
  mockTransition.mockResolvedValue({ ok: true, value: { applicationId: APP_ID, status: "approved" } });
});

describe("playaos_approve_member", () => {
  it("errors (does not mutate) without an account", async () => {
    const r = await callTool(makeServer(), "playaos_approve_member", { orgSlug: "waffles", applicationId: APP_ID }, {});
    expect(r.isError).toBe(true);
    expect(mockTransition).not.toHaveBeenCalled();
  });

  it("rejects a read-only token (no write scope), does not mutate", async () => {
    const r = await callTool(
      makeServer(),
      "playaos_approve_member",
      { orgSlug: "waffles", applicationId: APP_ID, confirm: true },
      READ_ONLY,
    );
    expect(r.isError).toBe(true);
    expect(mockTransition).not.toHaveBeenCalled();
  });

  it("rejects a camp the caller has no profile in, does not mutate", async () => {
    const r = await callTool(
      makeServer(),
      "playaos_approve_member",
      { orgSlug: "other-camp", applicationId: APP_ID, confirm: true },
      AUTHED,
    );
    expect(r.isError).toBe(true);
    expect(mockTransition).not.toHaveBeenCalled();
  });

  it("denies (does not mutate) when the caller's role can't update members", async () => {
    // A plain member has no Member ability at all.
    mockAbilityFindMany.mockResolvedValue([{ action: "read", subject: "Shift" }]);
    const r = await callTool(
      makeServer(),
      "playaos_approve_member",
      { orgSlug: "waffles", applicationId: APP_ID, confirm: true },
      AUTHED,
    );
    expect(r.isError).toBe(true);
    expect(mockTransition).not.toHaveBeenCalled();
  });

  it("previews without mutating or billing when confirm is omitted", async () => {
    const r = await callTool(
      makeServer(),
      "playaos_approve_member",
      { orgSlug: "waffles", applicationId: APP_ID },
      AUTHED,
    );
    expect(r.isError).toBeFalsy();
    const out = JSON.parse(r.content[0].text);
    expect(out.pending).toBe(true);
    expect(out.action).toBe("approve_member");
    expect(out.applicationId).toBe(APP_ID);
    expect(mockTransition).not.toHaveBeenCalled();
  });

  it("approves via transitionApplicationForOrg when confirmed, passing the resolved actor profile id", async () => {
    const r = await callTool(
      makeServer(),
      "playaos_approve_member",
      { orgSlug: "waffles", applicationId: APP_ID, confirm: true },
      AUTHED,
    );
    expect(r.isError).toBeFalsy();
    expect(mockTransition).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: "org-1",
        applicationId: APP_ID,
        to: "approved",
        actorProfileId: "profile-actor-1",
      }),
    );
    const out = JSON.parse(r.content[0].text);
    expect(out).toEqual({ ok: true, applicationId: APP_ID, status: "approved" });
  });

  it("surfaces a capacity failure as a clear tool error (not a throw)", async () => {
    mockTransition.mockResolvedValue({ ok: false, code: "capacity", error: "Camp is at capacity" });
    const r = await callTool(
      makeServer(),
      "playaos_approve_member",
      { orgSlug: "waffles", applicationId: APP_ID, confirm: true },
      AUTHED,
    );
    expect(r.isError).toBe(true);
    expect(r.content[0].text.toLowerCase()).toContain("cap");
  });

  it("surfaces a not_found failure as a tool error", async () => {
    mockTransition.mockResolvedValue({ ok: false, code: "not_found", error: "no such application" });
    const r = await callTool(
      makeServer(),
      "playaos_approve_member",
      { orgSlug: "waffles", applicationId: APP_ID, confirm: true },
      AUTHED,
    );
    expect(r.isError).toBe(true);
  });

  it("refuses an archived event's application with the EVENT_READ_ONLY envelope (ADR-128/132)", async () => {
    // Arrange
    mockTransition.mockResolvedValue({
      ok: false,
      code: "event_read_only",
      error: "This event is archived and read-only",
    });

    // Act
    const r = await callTool(
      makeServer(),
      "playaos_approve_member",
      { orgSlug: "waffles", applicationId: APP_ID, confirm: true },
      AUTHED,
    );

    // Assert
    expect(r.isError).toBe(true);
    expect(JSON.parse(r.content[0].text)).toEqual({
      error: "This event is archived and read-only, so its applications can't be approved.",
      code: "EVENT_READ_ONLY",
    });
  });

  it("refuses a full event's approval with the non-retryable EVENT_FULL envelope (playa-0i3qp.11.59)", async () => {
    const full =
      "This event is full. Free a confirmed seat, raise the event's capacity, or add them to the event waitlist.";
    mockTransition.mockResolvedValue({ ok: false, code: "event_full", error: full });

    const r = await callTool(
      makeServer(),
      "playaos_approve_member",
      { orgSlug: "waffles", applicationId: APP_ID, confirm: true },
      AUTHED,
    );

    expect(r.isError).toBe(true);
    const body = JSON.parse(r.content[0].text);
    expect(body).toEqual({ error: full, code: "EVENT_FULL" });
  });

  it("sanitizes a thrown DB error (no internals leak)", async () => {
    mockTransition.mockRejectedValueOnce(new Error("db exploded: secret connstring"));
    const r = await callTool(
      makeServer(),
      "playaos_approve_member",
      { orgSlug: "waffles", applicationId: APP_ID, confirm: true },
      AUTHED,
    );
    expect(r.isError).toBe(true);
    expect(r.content[0].text).not.toContain("secret connstring");
  });

  it("previews do NOT consume the per-account write budget; confirmed writes do", async () => {
    const server = makeServer();
    // A burst of previews must never exhaust the write limit.
    for (let i = 0; i < 30; i++) {
      const r = await callTool(server, "playaos_approve_member", { orgSlug: "waffles", applicationId: APP_ID }, AUTHED);
      expect(r.isError).toBeFalsy();
    }
    // A confirmed write still succeeds afterward (budget untouched by previews).
    const w = await callTool(
      server,
      "playaos_approve_member",
      { orgSlug: "waffles", applicationId: APP_ID, confirm: true },
      AUTHED,
    );
    expect(w.isError).toBeFalsy();
    expect(mockTransition).toHaveBeenCalledTimes(1);
  });
});
