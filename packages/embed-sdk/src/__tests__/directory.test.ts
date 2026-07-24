import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../auth", () => ({ ensureFreshToken: vi.fn().mockResolvedValue("tok-1") }));

import { ensureFreshToken } from "../auth";
import { EmbedDirectoryError, getDirectory } from "../directory";

afterEach(() => vi.restoreAllMocks());

describe("getDirectory", () => {
  it("fetches with token + camp key and returns the list", async () => {
    const rows = [
      { displayName: "Ada X.", photoUrl: null, homeCity: "SF", role: "member", adminTitle: null, is747: false },
    ];
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify(rows), { status: 200 }));
    const res = await getDirectory("camp-1");
    expect(ensureFreshToken).toHaveBeenCalledWith("camp-1");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.playaos.app/api/embed/v1/directory?camp_key=camp-1");
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer tok-1", "X-Camp-Key": "camp-1" });
    expect(res).toEqual(rows);
  });
  it("appends search + attending query params when provided", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]", { status: 200 }));
    await getDirectory("camp-1", { search: "  Ada  ", attending: true });
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.searchParams.get("camp_key")).toBe("camp-1");
    expect(url.searchParams.get("search")).toBe("Ada"); // trimmed
    expect(url.searchParams.get("attending")).toBe("true");
  });

  it("omits search/attending params when empty or false", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]", { status: 200 }));
    await getDirectory("camp-1", { search: "   ", attending: false });
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.searchParams.has("search")).toBe(false);
    expect(url.searchParams.has("attending")).toBe(false);
  });

  it("throws EmbedDirectoryError on non-ok", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 401 }));
    await expect(getDirectory("camp-1")).rejects.toBeInstanceOf(EmbedDirectoryError);
  });
});
