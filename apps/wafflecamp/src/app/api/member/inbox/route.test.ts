import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  backend: "legacy",
  auth: vi.fn(),
  canonicalAuth: vi.fn(),
  list: vi.fn(),
  markRead: vi.fn(),
  rpc: vi.fn(),
  upsert: vi.fn(),
  from: vi.fn(),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => m.backend }));
vi.mock("@/lib/playaos/api-request", () => ({ authenticatePlayaosApi: m.canonicalAuth }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn() }));
vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: m.auth,
  apiError: (error: string, status: number) => Response.json({ error }, { status }),
  apiSuccess: (data: unknown) => Response.json(data),
}));

import { GET, PUT } from "./route";

const PROFILE = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const row = {
  id: ID,
  category: "camp_announcements",
  title: "Hello",
  body: "Text",
  data: { link: "/member/shifts", sent_by: "private" },
  sent_at: null,
  created_at: "2026-10-10",
  read_at: null,
};
const payload = (overrides = {}) => ({
  notificationIds: [ID],
  expectedProfileId: PROFILE,
  expectedBackend: m.backend,
  ...overrides,
});
function request(method = "GET", body?: unknown, query = "") {
  return new Request(`https://test/api/member/inbox${query}`, {
    method,
    headers: { Authorization: "Bearer token", "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as NextRequest;
}
beforeEach(() => {
  vi.resetAllMocks();
  m.backend = "legacy";
  m.from.mockReturnValue({ upsert: m.upsert });
  m.upsert.mockResolvedValue({ error: null });
  m.rpc.mockImplementation(async (name) => ({ data: name === "get_user_notifications" ? [row] : 4, error: null }));
  m.auth.mockResolvedValue({ user: { id: PROFILE }, supabase: { rpc: m.rpc, from: m.from }, error: null });
  m.canonicalAuth.mockResolvedValue({
    member: { id: PROFILE },
    domains: { inbox: { list: m.list, markRead: m.markRead } },
  });
  m.list.mockResolvedValue({ notifications: [], total: 0, unreadCount: 0 });
});
describe("legacy inbox adapter", () => {
  it("reads own RPC window/count and strips private metadata", async () => {
    const res = await GET(request());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      total: 1,
      unreadCount: 4,
      receiptContext: { profileId: PROFILE, backend: "legacy", writeVersion: 1 },
    });
    expect(body.notifications[0]).toMatchObject({ sentAt: null, readAt: null, data: { link: "/member/shifts" } });
    expect(body.notifications[0].data).not.toHaveProperty("sent_by");
    expect(m.rpc).toHaveBeenCalledWith("get_user_notifications", { uid: PROFILE });
    expect(m.rpc).toHaveBeenCalledWith("unread_notification_count", { uid: PROFILE });
  });
  it("pages within the existing window while preserving the whole unread count", async () => {
    const body = await (await GET(request("GET", undefined, "?limit=1&offset=1"))).json();
    expect(body).toMatchObject({ notifications: [], total: 1, unreadCount: 4 });
  });
  it.each(["get_user_notifications", "unread_notification_count"])("propagates %s errors", async (target) => {
    m.rpc.mockImplementation(async (name) => ({
      data: name === "get_user_notifications" ? [row] : 4,
      error: name === target ? new Error("failed") : null,
    }));
    expect((await GET(request())).status).toBe(500);
  });
  it("acknowledges unique visible IDs using the user's bearer client", async () => {
    expect((await PUT(request("PUT", payload({ notificationIds: [ID, ID.toUpperCase()] })))).status).toBe(200);
    expect(m.upsert).toHaveBeenCalledWith([{ notification_id: ID, user_id: PROFILE }], {
      onConflict: "notification_id,user_id",
      ignoreDuplicates: true,
    });
  });
  it("rejects mixed inaccessible batches without any writes", async () => {
    expect((await PUT(request("PUT", payload({ notificationIds: [ID, OTHER] })))).status).toBe(404);
    expect(m.upsert).not.toHaveBeenCalled();
  });
  it("propagates receipt lookup and write errors", async () => {
    m.rpc.mockResolvedValueOnce({ data: null, error: new Error("read failed") });
    expect((await PUT(request("PUT", payload()))).status).toBe(500);
    expect(m.upsert).not.toHaveBeenCalled();
    m.upsert.mockResolvedValueOnce({ error: new Error("write failed") });
    expect((await PUT(request("PUT", payload()))).status).toBe(500);
  });
});
describe("canonical inbox adapter", () => {
  beforeEach(() => {
    m.backend = "playaos";
  });
  it("uses verified domains and server identity context", async () => {
    const res = await GET(request("GET", undefined, "?limit=20&offset=10"));
    expect(await res.json()).toMatchObject({
      receiptContext: { profileId: PROFILE, backend: "playaos", writeVersion: 1 },
    });
    expect(m.list).toHaveBeenCalledWith(20, 10);
    expect(m.auth).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
    expect((await PUT(request("PUT", payload()))).status).toBe(200);
    expect(m.markRead).toHaveBeenCalledWith([ID]);
  });
  it("preserves canonical auth/rejection status without legacy fallback", async () => {
    m.canonicalAuth.mockResolvedValueOnce(Response.json({ error: "Unauthorized" }, { status: 401 }));
    expect((await GET(request())).status).toBe(401);
    m.list.mockRejectedValueOnce(new ApiClientError(403, "FORBIDDEN", "Forbidden"));
    expect((await GET(request())).status).toBe(403);
    m.markRead.mockRejectedValueOnce(new ApiClientError(404, "NOT_FOUND", "Missing"));
    expect((await PUT(request("PUT", payload()))).status).toBe(404);
    expect(m.auth).not.toHaveBeenCalled();
    expect(m.upsert).not.toHaveBeenCalled();
  });
});
it.each([
  { expectedProfileId: OTHER },
  { expectedBackend: "playaos" },
])("rejects stale target expectations %o", async (changed) => {
  expect((await PUT(request("PUT", payload(changed)))).status).toBe(409);
  expect(m.upsert).not.toHaveBeenCalled();
  expect(m.markRead).not.toHaveBeenCalled();
});
it.each([
  [],
  ["invalid"],
  Array.from({ length: 101 }, () => ID),
])("rejects invalid ID batches", async (notificationIds) => {
  expect((await PUT(request("PUT", payload({ notificationIds })))).status).toBe(400);
  expect(m.rpc).not.toHaveBeenCalled();
});
it.each(["?limit=0", "?limit=101", "?offset=-1", "?offset=1.5"])("rejects bad pagination %s", async (query) => {
  expect((await GET(request("GET", undefined, query))).status).toBe(400);
  expect(m.rpc).not.toHaveBeenCalled();
});
it("requires auth", async () => {
  m.auth.mockResolvedValue({ user: null, error: "Unauthorized" });
  expect((await GET(request())).status).toBe(401);
  expect((await PUT(request("PUT", payload()))).status).toBe(401);
});
it("rejects malformed JSON and unknown identity fields", async () => {
  const bad = new Request("https://test/api/member/inbox", { method: "PUT", body: "{" }) as NextRequest;
  expect((await PUT(bad)).status).toBe(400);
  expect((await PUT(request("PUT", payload({ userId: OTHER })))).status).toBe(400);
  expect(m.upsert).not.toHaveBeenCalled();
});
