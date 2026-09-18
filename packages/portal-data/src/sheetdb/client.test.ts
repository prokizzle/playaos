import { afterEach, describe, expect, it, vi } from "vitest";

import { sheetdb } from "./client";
import { SheetdbError, SheetdbSheetEmptyError, SheetdbSheetNotFoundError } from "./errors";

function ok() {
  return { ok: true, status: 200, json: async () => [], text: async () => "" } as unknown as Response;
}

function failure(status: number, body: string) {
  return { ok: false, status, json: async () => ({}), text: async () => body } as unknown as Response;
}

const fetchMock = vi.fn();

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("sheetdb client", () => {
  it("clears then creates on sync, in that order", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue(ok());

    await sheetdb("api-1").sync([{ Name: "Ada" }], "Members");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [clearUrl, clearInit] = fetchMock.mock.calls[0];
    expect(clearUrl).toBe("https://sheetdb.io/api/v1/api-1/all?sheet=Members");
    expect(clearInit.method).toBe("DELETE");
    const [createUrl, createInit] = fetchMock.mock.calls[1];
    expect(createUrl).toBe("https://sheetdb.io/api/v1/api-1?sheet=Members");
    expect(createInit.method).toBe("POST");
    expect(createInit.body).toBe(JSON.stringify({ data: [{ Name: "Ada" }] }));
  });

  it("only clears when there are no rows", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue(ok());

    await sheetdb("api-1").sync([], "Members");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].method).toBe("DELETE");
  });

  it("tolerates a missing tab on clear and still creates it", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(failure(404, '{"error":"Sheet not found"}')).mockResolvedValueOnce(ok());

    await expect(sheetdb("api-1").sync([{ Name: "Ada" }], "Members")).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1].method).toBe("POST");
  });

  it("surfaces a missing tab when there is nothing to create", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(failure(404, '{"error":"Sheet not found"}'));

    const err = await sheetdb("api-1")
      .sync([], "Members")
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SheetdbSheetNotFoundError);
    expect((err as SheetdbSheetNotFoundError).sheet).toBe("Members");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("maps a header-less tab (400) to SheetdbSheetEmptyError", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(failure(400, '{"error":"Spreadsheet is empty"}'));

    const err = await sheetdb("api-1")
      .sync([{ Name: "Ada" }], "Members")
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SheetdbSheetEmptyError);
  });

  it("does not leak the response body for other failures", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValueOnce(failure(500, "secret api key leaked here"));

    const err = await sheetdb("api-1")
      .sync([{ Name: "Ada" }], "Members")
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SheetdbError);
    expect((err as Error).message).toBe("SheetDB API error (HTTP 500)");
    expect((err as Error).message).not.toContain("secret api key");
  });

  it("wraps an unexpected network failure in SheetdbError", async () => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    const err = await sheetdb("api-1")
      .sync([{ Name: "Ada" }], "Members")
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SheetdbError);
    expect((err as Error).message).toBe("SheetDB request failed");
    expect((err as SheetdbError).cause).toBeInstanceOf(TypeError);
  });
});
