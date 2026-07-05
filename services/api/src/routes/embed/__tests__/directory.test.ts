import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@playa-os/portal-infra/embed/auth", () => ({
  authenticateEmbedSubmissionRequest: (...a: unknown[]) => auth.fn(...a),
}));
const listMock = vi.hoisted(() => vi.fn());
vi.mock("@playa-os/db", () => ({
  listDirectoryProfiles: (...a: unknown[]) => listMock(...a),
  directoryDisplayName: (name: string) => `${name.split(" ")[0]} X.`,
}));

import { embedDirectory } from "../directory";

beforeEach(() => {
  auth.fn.mockReset();
  listMock.mockReset();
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
        displayName: "Ada X.",
        photoUrl: "https://cdn.playaos.app/photos/p1.jpg",
        homeCity: "SF",
        role: "member",
        adminTitle: null,
        is747: true,
      },
    ]);
    expect(JSON.stringify(body)).not.toContain("ada@x.com"); // no PII leaks even if the row carries it
    expect(listMock).toHaveBeenCalledWith("org-1");
  });
  it("401 on auth failure", async () => {
    auth.fn.mockResolvedValue({ orgId: null, profileId: null, error: "bad", status: 401 });
    expect((await embedDirectory.request("/")).status).toBe(401);
  });
  it("401 when profileId is null (anonymous)", async () => {
    auth.fn.mockResolvedValue({ orgId: "org-1", profileId: null, error: null });
    expect((await embedDirectory.request("/")).status).toBe(401);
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
