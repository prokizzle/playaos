import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ bearer: vi.fn(), cookie: vi.fn() }));
vi.mock("./request", () => ({ getPlayaosBearerMember: mocks.bearer, requirePlayaosMember: mocks.cookie }));

import { authenticatePlayaosApi } from "./api-request";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.cookie.mockResolvedValue({ domains: {}, member: { id: "m1", role: "admin" } });
});
it("missing/invalid bearer stays 401 even with a valid cookie", async () => {
  mocks.bearer.mockResolvedValue(null);
  const result = await authenticatePlayaosApi(new Request("https://camp.test/api/member/devices"));
  expect(result).toBeInstanceOf(Response);
  expect((result as Response).status).toBe(401);
  const bad = await authenticatePlayaosApi(
    new Request("https://camp.test/api/admin/members", { headers: { authorization: "Bearer invalid" } }),
    true,
    true,
  );
  expect((bad as Response).status).toBe(401);
  expect(mocks.cookie).not.toHaveBeenCalled();
});
it("binds safe browser admin reads to a verified cookie and rejects cross-origin writes", async () => {
  expect(await authenticatePlayaosApi(new Request("https://camp.test/api/admin/members"), true, true)).toEqual({
    domains: {},
    member: { id: "m1", role: "admin" },
  });
  const result = await authenticatePlayaosApi(
    new Request("https://camp.test/api/admin/members", { method: "POST", headers: { origin: "https://evil.test" } }),
    true,
    true,
  );
  expect((result as Response).status).toBe(403);
  expect(mocks.cookie).toHaveBeenCalledTimes(1);
});
it("rejects members before an admin operation", async () => {
  mocks.bearer.mockResolvedValue({ domains: {}, member: { id: "m1", role: "member" } });
  const result = await authenticatePlayaosApi(
    new Request("https://camp.test/api/admin/members", { headers: { authorization: "Bearer good" } }),
    true,
  );
  expect((result as Response).status).toBe(403);
});
