import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedSubmissionRequest: (...a: unknown[]) => auth.fn(...a),
}));
const listMock = vi.hoisted(() => vi.fn());
const accessMock = vi.hoisted(() => vi.fn());
const detailMock = vi.hoisted(() => vi.fn());
const attendanceMock = vi.hoisted(() => vi.fn());
const scopeMock = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/db", () => ({
  adminTeamScopeOf: (s: { kind: string; event?: { id: string }; year?: number }) =>
    s.kind === "event" ? { kind: "event", eventId: s.event?.id } : { kind: "annual", year: s.year },
  listDirectoryProfiles: (...a: unknown[]) => listMock(...a),
  getDirectoryMemberDetail: (...a: unknown[]) => detailMock(...a),
  directoryDisplayName: (name: string) => `${name.split(" ")[0]} X.`,
}));
vi.mock("@playa-os/portal-data/members/directory", () => ({
  canAccessDirectoryInScope: (...a: unknown[]) => accessMock(...a),
  getDirectoryAttendance: (...a: unknown[]) => attendanceMock(...a),
}));
// The real query schema and param check run; only the resolution is mocked.
vi.mock("../../../lib/event-scope", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../lib/event-scope")>()),
  resolveEmbedYearedEventScope: (...a: unknown[]) => scopeMock(...a),
}));

import { EventRequiredError, NotFoundError, ValidationError } from "../../../lib/errors";
import { errorHandler } from "../../../middleware/error-handler";
import { embedDirectory } from "../directory";

embedDirectory.onError(errorHandler);

const ANNUAL = { kind: "annual", year: 2031 } as const;
const EVENT_ID = "33333333-3333-4333-8333-333333333333";
const EVENT = { kind: "event", event: { id: EVENT_ID }, year: 2031 } as const;
// The admin-team scope the annual request scope reads (playa-0i3qp.11.2.66).
const ANNUAL_TEAMS = { kind: "annual", year: 2031 } as const;

beforeEach(() => {
  auth.fn.mockReset();
  listMock.mockReset();
  detailMock.mockReset();
  accessMock.mockReset();
  accessMock.mockResolvedValue(true);
  attendanceMock.mockReset();
  attendanceMock.mockResolvedValue(new Map());
  scopeMock.mockReset();
  scopeMock.mockResolvedValue(ANNUAL);
});

describe("GET /api/embed/v1/directory", () => {
  it("returns mapped members with no PII", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    listMock.mockResolvedValue([
      {
        id: "p1",
        name: "Ada Lovelace",
        playaName: null,
        directoryNameDisplay: "name",
        profilePhotoPath: "https://cdn.playaos.app/photos/p1.jpg",
        homeCity: "SF",
        role: "member",
        adminTitle: null,
        is747: true,
        email: "ada@x.com",
      },
    ]);
    const res = await embedDirectory.request("/");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual([
      {
        id: "p1",
        displayName: "Ada X.",
        photoUrl: "https://cdn.playaos.app/photos/p1.jpg",
        homeCity: "SF",
        role: "member",
        adminTitle: null,
        is747: true,
      },
    ]);
    expect(JSON.stringify(body)).not.toContain("ada@x.com"); // no PII leaks even if the row carries it
    expect(listMock).toHaveBeenCalledWith("org-1", { search: undefined, profileIds: undefined }, ANNUAL_TEAMS);
  });
  it("narrows attending=true to the members attending the resolved scope", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    scopeMock.mockResolvedValue(EVENT);
    attendanceMock.mockResolvedValue(new Map([["p2", { arrivalDate: null, departureDate: null }]]));
    listMock.mockResolvedValue([]);
    await embedDirectory.request(`/?search=%20Ada%20&attending=true&eventId=${EVENT_ID}`);
    expect(attendanceMock).toHaveBeenCalledWith("org-1", EVENT);
    expect(listMock).toHaveBeenCalledWith(
      "org-1",
      { search: "Ada", profileIds: ["p2"] },
      {
        kind: "event",
        eventId: EVENT_ID,
      },
    );
  });
  it("treats attending values other than 'true' as false and omits blank search", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    listMock.mockResolvedValue([]);
    await embedDirectory.request("/?search=%20%20&attending=1");
    expect(listMock).toHaveBeenCalledWith("org-1", { search: undefined, profileIds: undefined }, ANNUAL_TEAMS);
    expect(attendanceMock).not.toHaveBeenCalled();
  });
  it("401 on auth failure", async () => {
    auth.fn.mockResolvedValue({ orgId: null, profileId: null, error: "bad", status: 401 });
    expect((await embedDirectory.request("/")).status).toBe(401);
  });
  it("401 when profileId is null (anonymous)", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: null, error: null });
    expect((await embedDirectory.request("/")).status).toBe(401);
    expect(accessMock).not.toHaveBeenCalled();
  });
  it("403 when the member has not paid base dues", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    accessMock.mockResolvedValue(false);

    const res = await embedDirectory.request("/");

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Directory access requires paid dues", code: "dues_required" });
    expect(accessMock).toHaveBeenCalledWith("org-1", "p1", ANNUAL);
    expect(listMock).not.toHaveBeenCalled();
  });
  it("photoUrl is null when there is no photo", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    listMock.mockResolvedValue([
      {
        id: "p1",
        name: "Bo",
        playaName: null,
        directoryNameDisplay: "name",
        profilePhotoPath: null,
        homeCity: null,
        role: "member",
        adminTitle: null,
        is747: false,
      },
    ]);
    const body = await (await embedDirectory.request("/")).json();
    expect(body[0].photoUrl).toBeNull();
  });
});

describe("GET /api/embed/v1/directory/:memberId", () => {
  const MID = "11111111-1111-1111-1111-111111111111";

  it("returns the mapped member detail", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    detailMock.mockResolvedValue({
      id: MID,
      name: "Ada Lovelace",
      playaName: null,
      directoryNameDisplay: "name",
      profilePhotoPath: null,
      homeCity: "SF",
      role: "member",
      adminTitle: null,
      is747: false,
      bio: "hi there",
      socialMedia: { instagram: "ada" },
      yearsAttended: [2024, 2026],
    });
    attendanceMock.mockResolvedValue(new Map([[MID, { arrivalDate: "2026-08-25", departureDate: "2026-09-02" }]]));
    const res = await embedDirectory.request(`/${MID}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: MID,
      displayName: "Ada X.",
      photoUrl: null,
      homeCity: "SF",
      role: "member",
      adminTitle: null,
      is747: false,
      bio: "hi there",
      socialMedia: { instagram: "ada" },
      arrivalDate: "2026-08-25",
      departureDate: "2026-09-02",
      yearsAttended: [2024, 2026],
    });
    expect(detailMock).toHaveBeenCalledWith("org-1", MID, ANNUAL_TEAMS);
    expect(attendanceMock).toHaveBeenCalledWith("org-1", ANNUAL, MID);
  });
  it("passes through null socials when the member hides them", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    detailMock.mockResolvedValue({
      id: MID,
      name: "Bo",
      playaName: null,
      directoryNameDisplay: "name",
      profilePhotoPath: null,
      homeCity: null,
      role: "member",
      adminTitle: null,
      is747: false,
      bio: null,
      socialMedia: null,
      yearsAttended: [],
    });
    const body = await (await embedDirectory.request(`/${MID}`)).json();
    expect(body.socialMedia).toBeNull();
  });
  it("404 (not_found) for a malformed, non-UUID id without hitting the db", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    const res = await embedDirectory.request("/not-a-uuid");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Member not found", code: "not_found" });
    expect(detailMock).not.toHaveBeenCalled();
  });
  it("404 when a valid id is not a directory-eligible member", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    detailMock.mockResolvedValue(null);
    const res = await embedDirectory.request(`/${MID}`);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Member not found", code: "not_found" });
    expect(detailMock).toHaveBeenCalledWith("org-1", MID, ANNUAL_TEAMS);
    expect(attendanceMock).not.toHaveBeenCalled();
  });
  it("403 when the caller lacks directory access (detail not fetched)", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    accessMock.mockResolvedValue(false);
    const res = await embedDirectory.request(`/${MID}`);
    expect(res.status).toBe(403);
    expect(detailMock).not.toHaveBeenCalled();
  });
});

describe("embed directory event scope (playa-0i3qp.11.73)", () => {
  const MID = "11111111-1111-1111-1111-111111111111";
  beforeEach(() => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    listMock.mockResolvedValue([]);
    detailMock.mockResolvedValue(null);
  });

  it.each(["/", `/${MID}`])("%s resolves no params as the configured camp year", async (path) => {
    await embedDirectory.request(path);
    expect(scopeMock).toHaveBeenCalledWith("org-1", {});
    expect(accessMock).toHaveBeenCalledWith("org-1", "p1", ANNUAL);
  });

  it.each(["/", `/${MID}`])("%s passes an explicit event and year to the resolver", async (path) => {
    scopeMock.mockResolvedValue(EVENT);
    await embedDirectory.request(`${path}?eventId=${EVENT_ID}&year=2031`);
    expect(scopeMock).toHaveBeenCalledWith("org-1", { eventId: EVENT_ID, year: 2031 });
    expect(accessMock).toHaveBeenCalledWith("org-1", "p1", EVENT);
  });

  it.each(["/", `/${MID}`])("%s answers 409 EVENT_REQUIRED and reads nothing", async (path) => {
    scopeMock.mockRejectedValue(new EventRequiredError(2031, []));
    const res = await embedDirectory.request(path);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "EVENT_REQUIRED" });
    expect(accessMock).not.toHaveBeenCalled();
    expect(listMock).not.toHaveBeenCalled();
    expect(detailMock).not.toHaveBeenCalled();
  });

  it("answers a hidden or foreign event as 404 and a missing camp year as 400", async () => {
    scopeMock.mockRejectedValueOnce(new NotFoundError("Event", EVENT_ID));
    expect((await embedDirectory.request(`/?eventId=${EVENT_ID}`)).status).toBe(404);
    scopeMock.mockRejectedValueOnce(new ValidationError("Specify eventId or year: no active camp year is configured"));
    expect((await embedDirectory.request("/")).status).toBe(400);
    expect(listMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed eventId or year with 400 before resolving", async () => {
    expect((await embedDirectory.request("/?eventId=nope")).status).toBe(400);
    expect((await embedDirectory.request("/?year=abc")).status).toBe(400);
    expect(scopeMock).not.toHaveBeenCalled();
  });

  it("checks dues in the resolved scope: unpaid in the event is 403 even with other dues paid", async () => {
    scopeMock.mockResolvedValue(EVENT);
    accessMock.mockResolvedValue(false);
    const res = await embedDirectory.request(`/?eventId=${EVENT_ID}`);
    expect(res.status).toBe(403);
    expect(accessMock).toHaveBeenCalledWith("org-1", "p1", EVENT);
    expect(listMock).not.toHaveBeenCalled();
  });
});
