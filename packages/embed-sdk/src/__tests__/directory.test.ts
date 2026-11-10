import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../auth", () => ({ ensureFreshToken: vi.fn().mockResolvedValue("tok-1") }));

import { ensureFreshToken } from "../auth";
import { EmbedDirectoryError, getDirectory, getMemberDetail, isEventRequiredError } from "../directory";

afterEach(() => vi.restoreAllMocks());

describe("getDirectory", () => {
  it("fetches with token + camp key and returns the list", async () => {
    const rows = [
      {
        id: "p1",
        displayName: "Ada X.",
        photoUrl: null,
        homeCity: "SF",
        role: "member",
        adminTitle: null,
        is747: false,
      },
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

describe("getMemberDetail", () => {
  it("fetches /directory/:id with token + camp key and returns the detail", async () => {
    const detail = {
      id: "m9",
      displayName: "Ada X.",
      photoUrl: null,
      homeCity: "SF",
      role: "member",
      adminTitle: null,
      is747: false,
      bio: "hi",
      socialMedia: { instagram: "ada" },
      arrivalDate: null,
      departureDate: null,
      yearsAttended: [2026],
    };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify(detail), { status: 200 }));
    const res = await getMemberDetail("camp-1", "m9");
    expect(ensureFreshToken).toHaveBeenCalledWith("camp-1");
    const [url, init] = fetchMock.mock.calls[0];
    const parsed = new URL(String(url));
    expect(parsed.pathname).toBe("/api/embed/v1/directory/m9");
    expect(parsed.searchParams.get("camp_key")).toBe("camp-1");
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer tok-1", "X-Camp-Key": "camp-1" });
    expect(res).toEqual(detail);
  });

  it("throws EmbedDirectoryError on non-ok (e.g. 404)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 404 }));
    await expect(getMemberDetail("camp-1", "missing")).rejects.toBeInstanceOf(EmbedDirectoryError);
  });
});

describe("event scope (playa-0i3qp.11.73)", () => {
  const EVENT_ID = "33333333-3333-4333-8333-333333333333";

  it("sends eventId and year on the list and the detail", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("[]", { status: 200 }));
    await getDirectory("camp-1", { eventId: ` ${EVENT_ID} `, year: 2031, attending: true });
    await getMemberDetail("camp-1", "m9", { eventId: EVENT_ID, year: 2031 });
    for (const [url] of fetchMock.mock.calls) {
      const params = new URL(String(url)).searchParams;
      expect(params.get("eventId")).toBe(EVENT_ID);
      expect(params.get("year")).toBe("2031");
    }
    expect(new URL(String(fetchMock.mock.calls[0]?.[0])).searchParams.get("attending")).toBe("true");
  });

  it("omits eventId and year when unset", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("[]", { status: 200 }));
    await getDirectory("camp-1");
    await getMemberDetail("camp-1", "m9");
    for (const [url] of fetchMock.mock.calls) {
      const params = new URL(String(url)).searchParams;
      expect(params.has("eventId")).toBe(false);
      expect(params.has("year")).toBe(false);
    }
  });

  it("carries the API error code, so a 409 EVENT_REQUIRED is recognizable", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "Select an event", code: "EVENT_REQUIRED" }), { status: 409 }),
    );
    const err = await getDirectory("camp-1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EmbedDirectoryError);
    expect(err).toMatchObject({ status: 409, code: "EVENT_REQUIRED" });
    expect(isEventRequiredError(err)).toBe(true);
  });

  it("treats other failures, and a body with no code, as not EVENT_REQUIRED", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "nope", code: "dues_required" }), { status: 403 }),
    );
    const forbidden = await getDirectory("camp-1").catch((e: unknown) => e);
    expect(isEventRequiredError(forbidden)).toBe(false);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("not json", { status: 409 }));
    const bare = await getMemberDetail("camp-1", "m9").catch((e: unknown) => e);
    expect(bare).toMatchObject({ status: 409, code: null });
    expect(isEventRequiredError(bare)).toBe(false);
  });
});
