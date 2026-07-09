import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../auth", () => ({ ensureFreshToken: vi.fn().mockResolvedValue("tok-123") }));

import { ensureFreshToken } from "../auth";
import { EmbedDuesError, getMyDuesStatus } from "../dues-status";

afterEach(() => vi.restoreAllMocks());

describe("getMyDuesStatus", () => {
  it("sends the fresh token + camp key and returns the parsed status", async () => {
    const body = { paymentStatus: "unpaid", year: 2026, amountOwed: "80.00", amountPaid: "0.00", balance: "80.00" };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
    const res = await getMyDuesStatus("camp-1");
    expect(ensureFreshToken).toHaveBeenCalledWith("camp-1");
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.playaos.app/api/embed/v1/dues/me?camp_key=camp-1");
    expect((init as RequestInit).headers).toMatchObject({
      Authorization: "Bearer tok-123",
      "X-Camp-Key": "camp-1",
    });
    expect(res).toEqual(body);
  });

  it("throws EmbedDuesError on a non-ok response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 401 }));
    await expect(getMyDuesStatus("camp-1")).rejects.toBeInstanceOf(EmbedDuesError);
  });
});
