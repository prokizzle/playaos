import { beforeEach, describe, expect, it, vi } from "vitest";

// Mock @playa-os/db before importing the router so the apiKeyAuth middleware
// and the route handlers use our stubs instead of hitting the real DB.
const {
  validateApiKeyMock,
  listMemberTagsWithMemberCountMock,
  listMemberTagAssignmentsMock,
  changeMemberTagAssignmentMock,
  createMemberTagMock,
  updateMemberTagMock,
  deleteMemberTagMock,
  getMemberTagsMock,
  setMemberTagsMock,
} = vi.hoisted(() => ({
  validateApiKeyMock: vi.fn(),
  listMemberTagsWithMemberCountMock: vi.fn(),
  listMemberTagAssignmentsMock: vi.fn(),
  changeMemberTagAssignmentMock: vi.fn(),
  createMemberTagMock: vi.fn(),
  updateMemberTagMock: vi.fn(),
  deleteMemberTagMock: vi.fn(),
  getMemberTagsMock: vi.fn(),
  setMemberTagsMock: vi.fn(),
}));

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    isAccountDeletionPending: vi.fn().mockResolvedValue(false),
    getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
    listMemberTagsWithMemberCount: listMemberTagsWithMemberCountMock,
    listMemberTagAssignments: listMemberTagAssignmentsMock,
    changeMemberTagAssignment: changeMemberTagAssignmentMock,
    createMemberTag: createMemberTagMock,
    updateMemberTag: updateMemberTagMock,
    deleteMemberTag: deleteMemberTagMock,
    getMemberTags: getMemberTagsMock,
    setMemberTags: setMemberTagsMock,
  };
});

// Member token (PLA-1195): route the JWT verify + profile lookup through the
// shared helpers so `asMember()` / `asAdmin()` can prime them per test.
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));

const { tagsRouter } = await import("../tags");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, asPendingAdmin, MEMBER_HEADER, OTHER_PROFILE_ID, SELF_PROFILE_ID } = await import(
  "./member-token-helpers"
);
const { InvalidMemberError, InvalidMemberTagError } = await import("@playa-os/db");

// Mirror app-level error handling so middleware-thrown errors (Forbidden,
// Unauthenticated) map to status codes instead of bubbling as 500.
tagsRouter.onError(errorHandler);

// Valid v4 UUIDs (version nibble 4, variant nibble 8-b) — zod-openapi's
// uuid() uses a strict pattern, so all-same-digit placeholders won't pass.
const ORG_ID = "11111111-1111-4111-8111-111111111111";
const KEY_ID = "22222222-2222-4222-8222-222222222222";
const TAG_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
// Existing tests call as a camp admin (org key + admin member token); the
// org-key-only and non-admin cases live in the "member scoping" block below.
const ORG_KEY_ONLY = { Authorization: "Bearer pk_live_test" };
const AUTH_HEADER = { ...ORG_KEY_ONLY, ...MEMBER_HEADER };
const JSON_HEADER = { ...AUTH_HEADER, "Content-Type": "application/json" };

function tagRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TAG_ID,
    name: "VIP",
    description: null,
    color: "neutral",
    createdAt: "2026-01-01T00:00:00.000Z",
    orgId: ORG_ID,
    ...overrides,
  };
}

beforeEach(() => {
  asAdmin();
  validateApiKeyMock.mockReset();
  listMemberTagsWithMemberCountMock.mockReset();
  listMemberTagAssignmentsMock.mockReset();
  changeMemberTagAssignmentMock.mockReset();
  createMemberTagMock.mockReset();
  updateMemberTagMock.mockReset();
  deleteMemberTagMock.mockReset();
  getMemberTagsMock.mockReset();
  setMemberTagsMock.mockReset();
  // Default: a key with both read + write member scopes.
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: KEY_ID,
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
});

describe("GET /tags", () => {
  it("returns the org's tags", async () => {
    listMemberTagsWithMemberCountMock.mockResolvedValue([{ ...tagRow(), memberCount: 3 }]);
    const res = await tagsRouter.request("/tags", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listMemberTagsWithMemberCountMock).toHaveBeenCalledWith(ORG_ID);
    await expect(res.json()).resolves.toEqual([{ ...tagRow(), memberCount: 3 }]);
  });

  it("returns 403 when the key lacks members:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: KEY_ID, scopes: ["dues:read"], plan: "free" });
    const res = await tagsRouter.request("/tags", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listMemberTagsWithMemberCountMock).not.toHaveBeenCalled();
  });

  it("returns 401 with no Authorization header", async () => {
    const res = await tagsRouter.request("/tags");
    expect(res.status).toBe(401);
  });
});

describe("GET /tags/assignments", () => {
  it("returns the camp assignment set for an admin", async () => {
    const assignment = { memberId: MEMBER_ID, tagId: TAG_ID, tag: { id: TAG_ID, name: "VIP", color: "neutral" } };
    listMemberTagAssignmentsMock.mockResolvedValue([assignment]);
    const res = await tagsRouter.request("/tags/assignments", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listMemberTagAssignmentsMock).toHaveBeenCalledWith(ORG_ID);
    await expect(res.json()).resolves.toEqual([assignment]);
  });

  it("requires an admin member token", async () => {
    asMember();
    const res = await tagsRouter.request("/tags/assignments", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listMemberTagAssignmentsMock).not.toHaveBeenCalled();
  });

  it("denies pending admins until their profile is active", async () => {
    asPendingAdmin();
    const res = await tagsRouter.request("/tags/assignments", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listMemberTagAssignmentsMock).not.toHaveBeenCalled();
  });

  it("requires members:read scope", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: KEY_ID, scopes: ["dues:read"], plan: "free" });
    const res = await tagsRouter.request("/tags/assignments", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listMemberTagAssignmentsMock).not.toHaveBeenCalled();
  });
});

describe("POST /tags", () => {
  it("creates a tag and returns 201", async () => {
    createMemberTagMock.mockResolvedValue(tagRow({ name: "Lead", color: "red" }));
    const res = await tagsRouter.request("/tags", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ name: "Lead", color: "red" }),
    });
    expect(res.status).toBe(201);
    expect(createMemberTagMock).toHaveBeenCalledWith(ORG_ID, { name: "Lead", description: null, color: "red" });
    await expect(res.json()).resolves.toMatchObject({ name: "Lead", color: "red", orgId: ORG_ID });
  });

  it("returns 400 for an empty name", async () => {
    const res = await tagsRouter.request("/tags", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ name: "" }),
    });
    expect(res.status).toBe(400);
    expect(createMemberTagMock).not.toHaveBeenCalled();
  });

  it("returns 403 when the key lacks members:write", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: KEY_ID, scopes: ["members:read"], plan: "free" });
    const res = await tagsRouter.request("/tags", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ name: "Lead" }),
    });
    expect(res.status).toBe(403);
    expect(createMemberTagMock).not.toHaveBeenCalled();
  });
});

describe("PATCH /tags/:id", () => {
  it("updates a tag", async () => {
    updateMemberTagMock.mockResolvedValue(tagRow({ name: "Renamed" }));
    const res = await tagsRouter.request(`/tags/${TAG_ID}`, {
      method: "PATCH",
      headers: JSON_HEADER,
      body: JSON.stringify({ name: "Renamed" }),
    });
    expect(res.status).toBe(200);
    // Omitted description/color are passed through as undefined so PATCH leaves
    // them unchanged rather than clearing them.
    expect(updateMemberTagMock).toHaveBeenCalledWith(TAG_ID, ORG_ID, {
      name: "Renamed",
      description: undefined,
      color: undefined,
    });
    await expect(res.json()).resolves.toMatchObject({ name: "Renamed" });
  });

  it("returns 404 when the tag is not in the org (org-scoping)", async () => {
    updateMemberTagMock.mockResolvedValue(undefined);
    const res = await tagsRouter.request(`/tags/${TAG_ID}`, {
      method: "PATCH",
      headers: JSON_HEADER,
      body: JSON.stringify({ name: "Renamed" }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 403 when the key lacks members:write", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: KEY_ID, scopes: ["members:read"], plan: "free" });
    const res = await tagsRouter.request(`/tags/${TAG_ID}`, {
      method: "PATCH",
      headers: JSON_HEADER,
      body: JSON.stringify({ name: "Renamed" }),
    });
    expect(res.status).toBe(403);
    expect(updateMemberTagMock).not.toHaveBeenCalled();
  });
});

describe("DELETE /tags/:id", () => {
  it("deletes a tag and returns its id", async () => {
    deleteMemberTagMock.mockResolvedValue(tagRow());
    const res = await tagsRouter.request(`/tags/${TAG_ID}`, { method: "DELETE", headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(deleteMemberTagMock).toHaveBeenCalledWith(TAG_ID, ORG_ID);
    await expect(res.json()).resolves.toEqual({ id: TAG_ID });
  });

  it("returns 404 when the tag is not in the org (org-scoping)", async () => {
    deleteMemberTagMock.mockResolvedValue(undefined);
    const res = await tagsRouter.request(`/tags/${TAG_ID}`, { method: "DELETE", headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });

  it("returns 403 when the key lacks members:write", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: KEY_ID, scopes: ["members:read"], plan: "free" });
    const res = await tagsRouter.request(`/tags/${TAG_ID}`, { method: "DELETE", headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(deleteMemberTagMock).not.toHaveBeenCalled();
  });
});

describe("GET /members/:memberId/tags", () => {
  it("returns the member's tags", async () => {
    getMemberTagsMock.mockResolvedValue([tagRow()]);
    const res = await tagsRouter.request(`/members/${MEMBER_ID}/tags`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(getMemberTagsMock).toHaveBeenCalledWith(MEMBER_ID, ORG_ID);
    await expect(res.json()).resolves.toEqual([tagRow()]);
  });

  it("returns 403 when the key lacks members:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: KEY_ID, scopes: ["dues:read"], plan: "free" });
    const res = await tagsRouter.request(`/members/${MEMBER_ID}/tags`, { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(getMemberTagsMock).not.toHaveBeenCalled();
  });
});

describe("PUT /members/:memberId/tags", () => {
  it("replaces the member's tag set and returns the updated tags", async () => {
    setMemberTagsMock.mockResolvedValue(undefined);
    getMemberTagsMock.mockResolvedValue([tagRow()]);
    const res = await tagsRouter.request(`/members/${MEMBER_ID}/tags`, {
      method: "PUT",
      headers: JSON_HEADER,
      body: JSON.stringify({ tagIds: [TAG_ID] }),
    });
    expect(res.status).toBe(200);
    expect(setMemberTagsMock).toHaveBeenCalledWith({
      memberId: MEMBER_ID,
      orgId: ORG_ID,
      tagIds: [TAG_ID],
      assignedBy: SELF_PROFILE_ID,
    });
    await expect(res.json()).resolves.toEqual([tagRow()]);
  });

  it("clears all tags with an empty array", async () => {
    setMemberTagsMock.mockResolvedValue(undefined);
    getMemberTagsMock.mockResolvedValue([]);
    const res = await tagsRouter.request(`/members/${MEMBER_ID}/tags`, {
      method: "PUT",
      headers: JSON_HEADER,
      body: JSON.stringify({ tagIds: [] }),
    });
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual([]);
  });

  it("returns 400 when a tagId is not an org-owned tag", async () => {
    setMemberTagsMock.mockRejectedValue(new InvalidMemberTagError());
    const res = await tagsRouter.request(`/members/${MEMBER_ID}/tags`, {
      method: "PUT",
      headers: JSON_HEADER,
      body: JSON.stringify({ tagIds: [TAG_ID] }),
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({ code: "INVALID_TAG" });
    expect(getMemberTagsMock).not.toHaveBeenCalled();
  });

  it("returns 404 when the member is not in this org (cross-tenant guard)", async () => {
    setMemberTagsMock.mockRejectedValue(new InvalidMemberError());
    const res = await tagsRouter.request(`/members/${MEMBER_ID}/tags`, {
      method: "PUT",
      headers: JSON_HEADER,
      body: JSON.stringify({ tagIds: [TAG_ID] }),
    });
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toMatchObject({ code: "MEMBER_NOT_FOUND" });
    expect(getMemberTagsMock).not.toHaveBeenCalled();
  });

  it("returns 400 for a non-uuid tagId (zod validation)", async () => {
    const res = await tagsRouter.request(`/members/${MEMBER_ID}/tags`, {
      method: "PUT",
      headers: JSON_HEADER,
      body: JSON.stringify({ tagIds: ["not-a-uuid"] }),
    });
    expect(res.status).toBe(400);
    expect(setMemberTagsMock).not.toHaveBeenCalled();
  });

  it("returns 403 when the key lacks members:write", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG_ID, keyId: KEY_ID, scopes: ["members:read"], plan: "free" });
    const res = await tagsRouter.request(`/members/${MEMBER_ID}/tags`, {
      method: "PUT",
      headers: JSON_HEADER,
      body: JSON.stringify({ tagIds: [TAG_ID] }),
    });
    expect(res.status).toBe(403);
    expect(setMemberTagsMock).not.toHaveBeenCalled();
  });
});

describe("member scoping (PLA-1195)", () => {
  it("GET /tags stays org-level but tag writes require a member token", async () => {
    listMemberTagsWithMemberCountMock.mockResolvedValue([]);
    const list = await tagsRouter.request("/tags", { headers: ORG_KEY_ONLY });
    expect(list.status).toBe(200);

    setMemberTagsMock.mockResolvedValue(undefined);
    getMemberTagsMock.mockResolvedValue([]);
    const put = await tagsRouter.request(`/members/${MEMBER_ID}/tags`, {
      method: "PUT",
      headers: { ...ORG_KEY_ONLY, "Content-Type": "application/json" },
      body: JSON.stringify({ tagIds: [TAG_ID] }),
    });
    expect(put.status).toBe(401);
  });

  it("GET /members/:memberId/tags returns 401 with an org key but no member token", async () => {
    const res = await tagsRouter.request(`/members/${MEMBER_ID}/tags`, { headers: ORG_KEY_ONLY });
    expect(res.status).toBe(401);
    expect(getMemberTagsMock).not.toHaveBeenCalled();
  });

  it("reads a non-admin member's own tags, and 403s for someone else's", async () => {
    getMemberTagsMock.mockResolvedValue([]);
    const own = await tagsRouter.request(`/members/${SELF_PROFILE_ID}/tags`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(own.status).toBe(200);
    expect(getMemberTagsMock).toHaveBeenCalledWith(SELF_PROFILE_ID, ORG_ID);

    const other = await tagsRouter.request(`/members/${OTHER_PROFILE_ID}/tags`, {
      headers: { ...ORG_KEY_ONLY, ...asMember() },
    });
    expect(other.status).toBe(403);
    expect(getMemberTagsMock).toHaveBeenCalledTimes(1);
  });
});

describe("GET /members/me/tags (PLA-1195)", () => {
  it("resolves to the acting member", async () => {
    getMemberTagsMock.mockResolvedValue([tagRow()]);
    const res = await tagsRouter.request("/members/me/tags", { headers: { ...ORG_KEY_ONLY, ...asMember() } });
    expect(res.status).toBe(200);
    expect(getMemberTagsMock).toHaveBeenCalledWith(SELF_PROFILE_ID, ORG_ID);
  });
});

describe("admin tag mutations", () => {
  it.each([
    ["POST", "/tags", { name: "VIP" }],
    ["PATCH", `/tags/${TAG_ID}`, { name: "VIP" }],
    ["DELETE", `/tags/${TAG_ID}`, undefined],
    ["PUT", `/members/${MEMBER_ID}/tags`, { tagIds: [TAG_ID] }],
    ["POST", `/members/${MEMBER_ID}/tags/${TAG_ID}`, undefined],
    ["DELETE", `/members/${MEMBER_ID}/tags/${TAG_ID}`, undefined],
  ])("%s %s rejects missing, regular, and inactive admins", async (method, path, body) => {
    for (const [prime, status] of [
      [() => ({}), 401],
      [asMember, 403],
      [asPendingAdmin, 403],
    ] as const) {
      const memberHeaders = prime();
      const res = await tagsRouter.request(path, {
        method,
        headers: { ...ORG_KEY_ONLY, ...memberHeaders, "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      expect(res.status).toBe(status);
    }
    expect(createMemberTagMock).not.toHaveBeenCalled();
    expect(updateMemberTagMock).not.toHaveBeenCalled();
    expect(deleteMemberTagMock).not.toHaveBeenCalled();
    expect(setMemberTagsMock).not.toHaveBeenCalled();
    expect(changeMemberTagAssignmentMock).not.toHaveBeenCalled();
  });

  it("maps duplicate tag names to a conflict", async () => {
    createMemberTagMock.mockRejectedValue(new Error("query failed", { cause: { code: "23505" } }));
    const res = await tagsRouter.request("/tags", {
      method: "POST",
      headers: JSON_HEADER,
      body: JSON.stringify({ name: "VIP" }),
    });
    expect(res.status).toBe(409);
  });

  it("assigns only the requested tag and records the acting admin", async () => {
    changeMemberTagAssignmentMock.mockResolvedValue({ memberId: MEMBER_ID, tagId: TAG_ID });
    const res = await tagsRouter.request(`/members/${MEMBER_ID}/tags/${TAG_ID}`, {
      method: "POST",
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(200);
    expect(changeMemberTagAssignmentMock).toHaveBeenCalledWith({
      memberId: MEMBER_ID,
      tagId: TAG_ID,
      orgId: ORG_ID,
      assignedBy: SELF_PROFILE_ID,
      remove: false,
    });
  });

  it.each([new InvalidMemberError(), new InvalidMemberTagError()])(
    "hides cross-org assignment targets",
    async (error) => {
      changeMemberTagAssignmentMock.mockRejectedValue(error);
      const res = await tagsRouter.request(`/members/${MEMBER_ID}/tags/${TAG_ID}`, {
        method: "POST",
        headers: AUTH_HEADER,
      });
      expect(res.status).toBe(404);
    },
  );

  it("maps duplicate assignments to a conflict", async () => {
    changeMemberTagAssignmentMock.mockRejectedValue({ code: "23505" });
    const res = await tagsRouter.request(`/members/${MEMBER_ID}/tags/${TAG_ID}`, {
      method: "POST",
      headers: AUTH_HEADER,
    });
    expect(res.status).toBe(409);
  });
});
