import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./token", () => ({ getMemberToken: vi.fn() }));
vi.mock("./client", () => ({ getPlayaos: vi.fn() }));

import { getPlayaos } from "./client";
import { getCurrentMember } from "./current-member";
import { getMemberToken } from "./token";

const MEMBER = {
  id: "m1",
  email: "ada@example.com",
  name: "Ada",
  role: "admin",
  adminRoles: ["finance"],
  isDeveloper: false,
  profilePhotoPath: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getCurrentMember", () => {
  it("returns the member bound to the request token", async () => {
    vi.mocked(getMemberToken).mockResolvedValue("jwt");
    const sessionGet = vi.fn().mockResolvedValue(MEMBER);
    vi.mocked(getPlayaos).mockReturnValue({ session: { getCurrentMember: sessionGet } } as never);

    await expect(getCurrentMember()).resolves.toEqual(MEMBER);
    expect(getPlayaos).toHaveBeenCalledWith("jwt");
  });
});
