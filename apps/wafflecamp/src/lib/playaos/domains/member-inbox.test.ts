import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { buildMemberInboxDomain } from "./member-inbox";

vi.mock("../env", () => ({ getPlayaosApiUrl: () => "https://canonical.test/", getPlayaosApiKey: () => "pk_server" }));
beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
afterEach(() => vi.unstubAllGlobals());
it("attaches server key and bound member token to the new paginated contract", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ notifications: [], total: 0, unreadCount: 0 }));
  await buildMemberInboxDomain("jwt").list(100, 0);
  expect(fetch).toHaveBeenCalledWith(
    "https://canonical.test/api/v1/notifications/inbox?limit=100&offset=0",
    expect.objectContaining({
      cache: "no-store",
      headers: { Authorization: "Bearer pk_server", "X-PlayaOS-Member-Token": "jwt" },
    }),
  );
});
it("sends only explicit IDs and never the whole-inbox seen endpoint", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ success: true }));
  await buildMemberInboxDomain("jwt").markRead(["id"]);
  expect(fetch).toHaveBeenCalledWith(
    "https://canonical.test/api/v1/notifications/inbox/read",
    expect.objectContaining({ method: "PUT", body: JSON.stringify({ notificationIds: ["id"] }) }),
  );
  expect(fetch).toHaveBeenCalledOnce();
});
it.each([401, 403, 404, 409, 429, 500])("preserves upstream %s", async (status) => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ error: "Rejected", code: "REJECTED" }, { status }));
  await expect(buildMemberInboxDomain("jwt").list(100, 0)).rejects.toMatchObject({
    status,
    message: "Rejected",
    code: "REJECTED",
  });
});
it("rejects malformed successful responses", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ notifications: [], total: 0 }));
  await expect(buildMemberInboxDomain("jwt").list(100, 0)).rejects.toMatchObject({ status: 502 });
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ success: false }));
  await expect(buildMemberInboxDomain("jwt").markRead(["id"])).rejects.toMatchObject({ status: 502 });
});
it("requires a bound member token", async () => {
  await expect(buildMemberInboxDomain("").list(100, 0)).rejects.toThrow("member token");
  expect(fetch).not.toHaveBeenCalled();
});
