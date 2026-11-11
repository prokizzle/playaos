import { OpenAPIHono } from "@hono/zod-openapi";
import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The task, menu-item and budget lists read an event's rows by its id alone (yearOrEventRows), so an
 * undated event sent without `year` lists its rows instead of 400 (playa-0i3qp.11.100). Runs the real
 * services/api scope resolver; only the portal-data event lookup is stubbed.
 */

const db = vi.hoisted(() => ({
  validateApiKey: vi.fn(),
  listTasks: vi.fn(),
  listMenuItems: vi.fn(),
  listBudgetItems: vi.fn(),
}));
const { resolveScopeMock } = vi.hoisted(() => ({ resolveScopeMock: vi.fn() }));

vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  ...db,
  checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
}));
vi.mock("@playa-os/portal-data/org/event-scope", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/org/event-scope")>()),
  resolveEventScope: resolveScopeMock,
}));

const { tasksRouter } = await import("../tasks");
const { kitchenRouter } = await import("../kitchen");
const { budgetRouter } = await import("../budget");
const { errorHandler } = await import("../../../middleware/error-handler");

const app = new OpenAPIHono();
app.onError(errorHandler);
app.route("/", tasksRouter);
app.route("/", kitchenRouter);
app.route("/", budgetRouter);

const ORG = "11111111-1111-4111-8111-111111111111";
const UNDATED = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  vi.clearAllMocks();
  db.validateApiKey.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["tasks:read", "kitchen:read", "budget:read"],
    plan: "free",
  });
  for (const list of [db.listTasks, db.listMenuItems, db.listBudgetItems]) list.mockResolvedValue([]);
  resolveScopeMock.mockResolvedValue({
    status: "event",
    event: { id: UNDATED, name: "Undated", slug: "undated", status: "published", startDate: null, endDate: null },
  });
});

describe("event lists for an undated event", () => {
  it.each([
    ["/tasks", db.listTasks],
    ["/kitchen/menu-items", db.listMenuItems],
    ["/budget/items", db.listBudgetItems],
  ])("%s lists the event's rows by eventId alone, with no year", async (path, list) => {
    const res = await app.request(`${path}?eventId=${UNDATED}`, { headers: { Authorization: "Bearer pk_live_test" } });

    expect(res.status).toBe(200);
    expect(list).toHaveBeenCalledWith(ORG, expect.objectContaining({ eventId: UNDATED }));
    expect(list.mock.calls[0]?.[1]).not.toHaveProperty("year");
  });
});
