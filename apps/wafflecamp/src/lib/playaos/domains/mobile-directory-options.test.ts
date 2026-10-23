import { ApiClientError } from "@playaos/api-client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../env", () => ({ getPlayaosApiKey: () => "server-key", getPlayaosApiUrl: () => "https://api.playaos.test" }));

import { readMobileDirectoryOptions } from "./mobile-directory-options";

afterEach(() => vi.unstubAllGlobals());
describe("directory options self REST bridge", () => {
  it("binds org key and member JWT separately and rejects invalid success shapes", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ year: 2026, myShelterId: null, shiftTypes: [] }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(readMobileDirectoryOptions("member-jwt")).resolves.toEqual({
      year: 2026,
      myShelterId: null,
      shiftTypes: [],
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.playaos.test/api/v1/members/me/directory-options",
      expect.objectContaining({
        cache: "no-store",
        headers: { Authorization: "Bearer server-key", "X-PlayaOS-Member-Token": "member-jwt" },
      }),
    );
    fetchMock.mockResolvedValue(Response.json({ myShelterId: null }));
    await expect(readMobileDirectoryOptions("member-jwt")).rejects.toMatchObject({ status: 502 });
  });
  it("preserves upstream rejection and never dispatches an org-only read", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ error: "Denied", code: "FORBIDDEN" }, { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(readMobileDirectoryOptions("jwt")).rejects.toBeInstanceOf(ApiClientError);
    await expect(readMobileDirectoryOptions("")).rejects.toThrow("require a member token");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
