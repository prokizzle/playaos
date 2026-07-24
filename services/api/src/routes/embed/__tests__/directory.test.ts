import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedSubmissionRequest: (...a: unknown[]) => auth.fn(...a),
}));
const listMock = vi.hoisted(() => vi.fn());
const accessMock = vi.hoisted(() => vi.fn());
const detailMock = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/db", () => ({
  listDirectoryProfiles: (...a: unknown[]) => listMock(...a),
  getDirectoryMemberDetail: (...a: unknown[]) => detailMock(...a),
  canAccessMemberDirectory: (...a: unknown[]) => accessMock(...a),
  directoryDisplayName: (name: string) => `${name.split(" ")[0]} X.`,
}));

import { embedDirectory } from "../directory";

beforeEach(() => {
  auth.fn.mockReset();
  listMock.mockReset();
  detailMock.mockReset();
  accessMock.mockReset();
  accessMock.mockResolvedValue(true);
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
    expect(listMock).toHaveBeenCalledWith("org-1", { search: undefined, attendingOnly: false });
  });
  it("passes search + attending query params through to the query", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    listMock.mockResolvedValue([]);
    await embedDirectory.request("/?search=%20Ada%20&attending=true");
    expect(listMock).toHaveBeenCalledWith("org-1", { search: "Ada", attendingOnly: true });
  });
  it("treats attending values other than 'true' as false and omits blank search", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    listMock.mockResolvedValue([]);
    await embedDirectory.request("/?search=%20%20&attending=1");
    expect(listMock).toHaveBeenCalledWith("org-1", { search: undefined, attendingOnly: false });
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
    expect(accessMock).toHaveBeenCalledWith("org-1", "p1");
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
      arrivalDate: "2026-08-25",
      departureDate: "2026-09-02",
      yearsAttended: [2024, 2026],
    });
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
    expect(detailMock).toHaveBeenCalledWith("org-1", MID);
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
      arrivalDate: null,
      departureDate: null,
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
    expect(detailMock).toHaveBeenCalledWith("org-1", MID);
  });
  it("403 when the caller lacks directory access (detail not fetched)", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: "p1", error: null });
    accessMock.mockResolvedValue(false);
    const res = await embedDirectory.request(`/${MID}`);
    expect(res.status).toBe(403);
    expect(detailMock).not.toHaveBeenCalled();
  });
});
