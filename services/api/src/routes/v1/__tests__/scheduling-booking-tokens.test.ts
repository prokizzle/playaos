import { EventReadOnlyError } from "@playa-os/portal-infra/errors";
import { beforeEach, expect, it, vi } from "vitest";

const mock = vi.hoisted(() => ({ key: vi.fn(), create: vi.fn(), eventCheck: vi.fn() }));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  validateApiKey: mock.key,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async (original) => ({
  ...(await original<typeof import("@playa-os/auth")>()),
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/scheduling/tokens", () => ({
  createBookingToken: mock.create,
  getBookingToken: vi.fn(),
}));
// The archived-event check (ADR-132); writable unless a test says not.
const TX = vi.hoisted(() => ({ tx: "token-write" }));
vi.mock("../../../lib/application-event-writable", () => ({
  withWritableApplicationEvent: async (orgId: string, id: string, write: (tx: unknown) => Promise<unknown>) => {
    await mock.eventCheck(orgId, id);
    return write(TX);
  },
}));
const { schedulingRouter } = await import("../scheduling");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, MEMBER_HEADER } = await import("./member-token-helpers");
schedulingRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const APP = "33333333-3333-4333-8333-333333333333";
const LINK = "44444444-4444-4444-8444-444444444444";
const headers = { Authorization: "Bearer pk_live_test", "Content-Type": "application/json", ...MEMBER_HEADER };

function post() {
  return schedulingRouter.request("/booking-tokens", {
    method: "POST",
    headers,
    body: JSON.stringify({ applicationId: APP, bookingLinkId: LINK }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  asAdmin();
  mock.key.mockResolvedValue({ orgId: ORG, keyId: "key", scopes: ["applications:write"], plan: "free" });
  mock.eventCheck.mockResolvedValue(undefined);
  mock.create.mockResolvedValue({ id: "t-1", token: "abc" });
});

it("creates the token inside the application's event-writable transaction (playa-0i3qp.11.2.39)", async () => {
  expect((await post()).status).toBe(201);
  expect(mock.eventCheck).toHaveBeenCalledWith(ORG, APP);
  expect(mock.create).toHaveBeenCalledWith(TX, ORG, { applicationId: APP, bookingLinkId: LINK });
});

it("refuses an archived event with 403 EVENT_READ_ONLY, not a 400", async () => {
  mock.eventCheck.mockRejectedValueOnce(new EventReadOnlyError());
  const res = await post();
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ code: "EVENT_READ_ONLY" });
  expect(mock.create).not.toHaveBeenCalled();
});

it("still maps a missing application to 404", async () => {
  mock.create.mockRejectedValueOnce(new Error("Application not found"));
  expect((await post()).status).toBe(404);
});

it("answers an invalid body from the route's validator, before the handler runs (#2334 review)", async () => {
  // `c.req.valid("json")` only reads what the validator middleware already accepted, so it cannot
  // throw: reading it before the handler's try maps a bad body exactly as reading it inside did.
  const res = await schedulingRouter.request("/booking-tokens", {
    method: "POST",
    headers,
    body: JSON.stringify({ applicationId: "not-a-uuid" }),
  });
  expect(res.status).toBe(400);
  expect(await res.json()).toMatchObject({ success: false, error: { name: "ZodError" } });
  expect(mock.eventCheck).not.toHaveBeenCalled();
  expect(mock.create).not.toHaveBeenCalled();
});
