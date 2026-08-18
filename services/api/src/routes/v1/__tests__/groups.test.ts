import { NotFoundError } from "@playa-os/portal-infra/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listGroupsMock = vi.fn();
const listGroupRosterMock = vi.fn();
const createGroupWithLeaderMock = vi.fn();
const requireOrgGroupMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  };
});

vi.mock("@playa-os/portal-data/queries/member-groups-admin", () => ({
  listGroups: (...args: unknown[]) => listGroupsMock(...args),
  listGroupRoster: (...args: unknown[]) => listGroupRosterMock(...args),
  createGroupWithLeader: (...args: unknown[]) => createGroupWithLeaderMock(...args),
  requireOrgGroup: (...args: unknown[]) => requireOrgGroupMock(...args),
}));

const { groupsRouter } = await import("../groups");
const { errorHandler } = await import("../../../middleware/error-handler");

groupsRouter.onError(errorHandler);

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_ID = "33333333-3333-4333-8333-333333333333";
const LEADER_ID = "44444444-4444-4444-8444-444444444444";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG_ID,
    keyId: "22222222-2222-4222-8222-222222222222",
    scopes: ["members:read", "members:write"],
    plan: "free",
  });
  requireOrgGroupMock.mockResolvedValue({ id: GROUP_ID });
});

describe("GET /groups (PLA-1113)", () => {
  it("lists groups", async () => {
    listGroupsMock.mockResolvedValueOnce([{ id: GROUP_ID, name: "Kitchen", memberCount: 3 }]);
    const res = await groupsRouter.request("/groups", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(listGroupsMock).toHaveBeenCalledWith(ORG_ID);
  });

  it("rejects missing auth", async () => {
    const res = await groupsRouter.request("/groups");
    expect(res.status).toBe(401);
  });
});

describe("GET /groups/:id", () => {
  it("returns the roster", async () => {
    listGroupRosterMock.mockResolvedValueOnce([{ membershipId: "m1", profileId: LEADER_ID, role: "leader" }]);
    const res = await groupsRouter.request(`/groups/${GROUP_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    expect(requireOrgGroupMock).toHaveBeenCalledWith(GROUP_ID, ORG_ID);
    expect(listGroupRosterMock).toHaveBeenCalledWith(GROUP_ID, ORG_ID);
  });

  it("returns 404 when the group is not in this org", async () => {
    requireOrgGroupMock.mockRejectedValueOnce(new NotFoundError("Group"));
    const res = await groupsRouter.request(`/groups/${GROUP_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
    expect(listGroupRosterMock).not.toHaveBeenCalled();
  });
});

describe("POST /groups", () => {
  it("creates a group with a leader", async () => {
    createGroupWithLeaderMock.mockResolvedValueOnce({ id: GROUP_ID });
    const res = await groupsRouter.request("/groups", {
      method: "POST",
      headers: { ...AUTH_HEADER, "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Kitchen", leaderProfileId: LEADER_ID }),
    });
    expect(res.status).toBe(201);
    expect(createGroupWithLeaderMock).toHaveBeenCalledWith({
      orgId: ORG_ID,
      name: "Kitchen",
      leaderProfileId: LEADER_ID,
    });
  });
});
