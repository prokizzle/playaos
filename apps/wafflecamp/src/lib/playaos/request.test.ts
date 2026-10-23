import { beforeEach, describe, expect, it, vi } from "vitest";

import { getPlayaos } from "./client";
import { getPlayaosBearerMember, requirePlayaosAdmin } from "./request";
import { getMemberToken } from "./token";

vi.mock("./client", () => ({ getPlayaos: vi.fn() }));
vi.mock("./token", () => ({ getMemberToken: vi.fn() }));

beforeEach(() => vi.resetAllMocks());

describe("requirePlayaosAdmin", () => {
  it("rejects a missing token before constructing the facade", async () => {
    vi.mocked(getMemberToken).mockResolvedValue(null);
    await expect(requirePlayaosAdmin()).rejects.toMatchObject({ code: "AUTH_REQUIRED" });
    expect(getPlayaos).not.toHaveBeenCalled();
  });

  it.each([null, "member", "applicant"])("rejects non-admin role %s", async (role) => {
    vi.mocked(getMemberToken).mockResolvedValue("member-token");
    vi.mocked(getPlayaos).mockReturnValue({
      session: { getCurrentMember: vi.fn().mockResolvedValue(role ? { role } : null) },
    } as unknown as ReturnType<typeof getPlayaos>);
    await expect(requirePlayaosAdmin()).rejects.toMatchObject({ code: role ? "FORBIDDEN" : "AUTH_REQUIRED" });
  });

  it.each(["admin", "super_admin"])("returns the member-bound facade for %s", async (role) => {
    vi.mocked(getMemberToken).mockResolvedValue("member-token");
    const domains = {
      session: { getCurrentMember: vi.fn().mockResolvedValue({ role }) },
    } as unknown as ReturnType<typeof getPlayaos>;
    vi.mocked(getPlayaos).mockReturnValue(domains);
    await expect(requirePlayaosAdmin()).resolves.toBe(domains);
    expect(getPlayaos).toHaveBeenCalledWith("member-token");
  });
});

describe("getPlayaosBearerMember", () => {
  const request = (authorization?: string) =>
    new Request("http://localhost/api/member/packing", {
      headers: authorization ? { authorization } : {},
    });

  it.each([undefined, "Basic abc", "Bearer  "])("returns null without a bearer token (%s)", async (header) => {
    await expect(getPlayaosBearerMember(request(header))).resolves.toBeNull();
    expect(getPlayaos).not.toHaveBeenCalled();
  });

  it("returns null when PlayaOS does not recognise the token", async () => {
    vi.mocked(getPlayaos).mockReturnValue({
      session: { getCurrentMember: vi.fn().mockResolvedValue(null) },
    } as unknown as ReturnType<typeof getPlayaos>);
    await expect(getPlayaosBearerMember(request("Bearer stale"))).resolves.toBeNull();
    expect(getPlayaos).toHaveBeenCalledWith("stale");
  });

  it("binds the facade to the bearer token", async () => {
    const domains = {
      session: { getCurrentMember: vi.fn().mockResolvedValue({ id: "m1" }) },
    } as unknown as ReturnType<typeof getPlayaos>;
    vi.mocked(getPlayaos).mockReturnValue(domains);
    await expect(getPlayaosBearerMember(request("Bearer good"))).resolves.toEqual({ domains, member: { id: "m1" } });
    expect(getPlayaos).toHaveBeenCalledWith("good");
  });
});
