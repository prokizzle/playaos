import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  key: vi.fn(),
  operation: vi.fn(),
  workflow: vi.fn(),
  planner: vi.fn(),
  view: vi.fn(),
  mobile: vi.fn(),
  memberAction: vi.fn(),
  activeYear: vi.fn(),
  resolveScope: vi.fn(),
}));
vi.mock("@playa-os/db", async () => ({
  ...(await (await import("./member-token-helpers")).actualRateLimitPolicy()),
  validateApiKey: mocks.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
// The id-keyed archived-event check (ADR-128/132) finds no row here, so it falls through to the writer.
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      shifts: { findFirst: vi.fn().mockResolvedValue(undefined) },
      shiftSignups: { findFirst: vi.fn().mockResolvedValue(undefined) },
    },
  },
}));
vi.mock("@playa-os/portal-data/shifts/admin-operations", () => ({
  runShiftAdminOperation: mocks.operation,
  ShiftAdminOperationError: class extends Error {
    constructor(
      public code: string,
      message: string,
    ) {
      super(message);
    }
  },
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: mocks.activeYear }));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: mocks.resolveScope,
}));
vi.mock("@playa-os/portal-data/shifts/admin-workflow", () => ({ runShiftAdminWorkflow: mocks.workflow }));
vi.mock("@playa-os/portal-data/shifts/planner", () => ({ getShiftPlannerData: mocks.planner }));
vi.mock("@playa-os/portal-data/shifts/member-view", () => ({ getMemberShiftView: mocks.view }));
vi.mock("@playa-os/portal-data/shifts/member-mobile", () => ({
  getMobileShifts: mocks.mobile,
  runMemberShiftAction: mocks.memberAction,
}));
const { shiftMemberMobileRouter } = await import("../shift-member-mobile");
const { shiftOperationsRouter } = await import("../shift-operations");
const { shiftWorkflowRouter } = await import("../shift-workflow");
const { shiftPlannerRouter } = await import("../shift-planner");
const { shiftMemberViewRouter } = await import("../shift-member-view");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, asInactiveAdmin, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
for (const router of [
  shiftOperationsRouter,
  shiftWorkflowRouter,
  shiftPlannerRouter,
  shiftMemberViewRouter,
  shiftMemberMobileRouter,
])
  router.onError(errorHandler);
const ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const key = { Authorization: "Bearer pk_live_test" };
const headers = { ...key, ...MEMBER_HEADER, "Content-Type": "application/json" };
beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  mocks.key.mockResolvedValue({
    orgId: "org-a",
    keyId: "key-a",
    scopes: ["shifts:read", "shifts:write", "members:read"],
  });
  mocks.operation.mockResolvedValue({ id: ID });
  mocks.workflow.mockResolvedValue({ assignedCount: 1 });
  mocks.planner.mockResolvedValue({ year: 2030, shelters: [], members: [] });
  mocks.view.mockResolvedValue({ arrivalDate: null, departureDate: null, shifts: [] });
  mocks.activeYear.mockResolvedValue({ year: 2030 });
  mocks.resolveScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
});
describe("shift cutover authorization and validation", () => {
  it.each([asMember, asInactiveAdmin])("rejects non-active-admin operations and planning", async (actor) => {
    actor();
    expect(
      (
        await shiftOperationsRouter.request("/admin/shifts/operations", {
          method: "POST",
          headers,
          body: JSON.stringify({ action: "delete_shift", id: ID }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await shiftWorkflowRouter.request("/admin/shifts/workflow", {
          method: "POST",
          headers,
          body: JSON.stringify({ action: "publish" }),
        })
      ).status,
    ).toBe(403);
    expect((await shiftPlannerRouter.request("/admin/shifts/planner", { headers })).status).toBe(403);
    expect(mocks.operation).not.toHaveBeenCalled();
    expect(mocks.workflow).not.toHaveBeenCalled();
  });
  it("rejects an org key without a member token", async () => {
    expect((await shiftMemberViewRouter.request("/members/shifts/view", { headers: key })).status).toBe(401);
    expect(mocks.view).not.toHaveBeenCalled();
  });
  it("passes the verified org into writes", async () => {
    const operation = { action: "delete_shift", id: ID };
    expect(
      (
        await shiftOperationsRouter.request("/admin/shifts/operations", {
          method: "POST",
          headers,
          body: JSON.stringify(operation),
        })
      ).status,
    ).toBe(200);
    expect(mocks.operation).toHaveBeenCalledWith("org-a", operation);
  });
  it("passes the verified actor into assignment", async () => {
    const operation = { action: "assign_member", shiftId: ID, memberId: ID, forceAssign: true };
    expect(
      (
        await shiftWorkflowRouter.request("/admin/shifts/workflow", {
          method: "POST",
          headers,
          body: JSON.stringify(operation),
        })
      ).status,
    ).toBe(200);
    expect(mocks.workflow).toHaveBeenCalledWith("org-a", SELF_PROFILE_ID, operation);
  });
  it.each([
    { action: "create_shift", shiftTypeId: ID, shiftDate: "bad", startTime: "09:00", endTime: "10:00", maxSlots: 2 },
    { action: "update_shift", id: ID },
    { action: "signup_role", id: ID, role: "owner" },
    { action: "delete_shift", id: ID, orgId: "other" },
  ])("rejects invalid body %j", async (body) => {
    expect(
      (
        await shiftOperationsRouter.request("/admin/shifts/operations", {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        })
      ).status,
    ).toBe(400);
    expect(mocks.operation).not.toHaveBeenCalled();
  });
  it("requires member read permission for private planner data", async () => {
    mocks.key.mockResolvedValue({ orgId: "org-a", keyId: "key-a", scopes: ["shifts:read"] });
    expect((await shiftPlannerRouter.request("/admin/shifts/planner", { headers })).status).toBe(403);
    expect(mocks.planner).not.toHaveBeenCalled();
  });
  it("reads member assignments only for the verified self", async () => {
    asMember();
    expect((await shiftMemberViewRouter.request(`/members/shifts/view?memberId=${ID}`, { headers })).status).toBe(200);
    expect(mocks.view).toHaveBeenCalledWith("org-a", SELF_PROFILE_ID, { year: 2030 });
  });
});

it("mobile actions ignore any caller-controlled member identity", async () => {
  asMember();
  mocks.memberAction.mockResolvedValue({ success: true });
  const response = await shiftMemberMobileRouter.request("/members/shifts/actions", {
    method: "POST",
    headers,
    body: JSON.stringify({ action: "signup", shiftId: ID }),
  });
  expect(response.status).toBe(200);
  expect(mocks.memberAction).toHaveBeenCalledWith("org-a", SELF_PROFILE_ID, { action: "signup", shiftId: ID });
});
it("mobile actions reject extra member override", async () => {
  expect(
    (
      await shiftMemberMobileRouter.request("/members/shifts/actions", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "signup", shiftId: ID, memberId: ID }),
      })
    ).status,
  ).toBe(400);
  expect(mocks.memberAction).not.toHaveBeenCalled();
});
