import { beforeEach, describe, expect, it, vi } from "vitest";

const validateApiKeyMock = vi.fn();
const listTasksMock = vi.fn();
const getTaskByIdMock = vi.fn();

vi.mock("@playa-os/db", async () => {
  const actual = await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db");
  return {
    ...actual,
    validateApiKey: validateApiKeyMock,
    checkRateLimit: vi.fn().mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null }),
    listTasks: listTasksMock,
    getTaskById: getTaskByIdMock,
  };
});

const { tasksRouter } = await import("../tasks");
const { errorHandler } = await import("../../../middleware/error-handler");

tasksRouter.onError(errorHandler);

const ORG = "11111111-1111-4111-8111-111111111111";
const EVENT_ID = "44444444-4444-4444-8444-444444444444";
const TASK_ID = "33333333-3333-4333-8333-333333333333";
const AUTH_HEADER = { Authorization: "Bearer pk_live_test" };

function taskRow(overrides: Record<string, unknown> = {}) {
  return {
    id: TASK_ID,
    orgId: ORG,
    eventId: null,
    title: "Build shade structure",
    description: null,
    phase: "build_week",
    priority: "medium",
    status: "open",
    team: "infrastructure",
    dueDate: null,
    assigneeId: null,
    completedAt: null,
    dependencies: null,
    notes: null,
    year: 2026,
    minPeopleRequired: 1,
    isSafetyCritical: false,
    parentTaskId: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  validateApiKeyMock.mockResolvedValue({
    orgId: ORG,
    keyId: "22222222-2222-2222-2222-222222222222",
    scopes: ["tasks:read"],
    plan: "free",
  });
});

describe("GET /tasks", () => {
  it("lists tasks scoped to the key's org", async () => {
    listTasksMock.mockResolvedValueOnce([taskRow()]);
    const res = await tasksRouter.request("/tasks?phase=build_week", { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ id: string }> };
    expect(body.data[0].id).toBe(TASK_ID);
    expect(listTasksMock).toHaveBeenCalledWith(
      ORG,
      expect.objectContaining({ phase: "build_week", limit: 51, offset: 0 }),
    );
  });

  it("returns 403 when the key lacks tasks:read", async () => {
    validateApiKeyMock.mockResolvedValueOnce({ orgId: ORG, keyId: "k", scopes: [], plan: "free" });
    const res = await tasksRouter.request("/tasks", { headers: AUTH_HEADER });
    expect(res.status).toBe(403);
    expect(listTasksMock).not.toHaveBeenCalled();
  });

  it("serializes event tasks without inventing an annual year", async () => {
    listTasksMock.mockResolvedValueOnce([taskRow({ eventId: EVENT_ID, year: null })]);
    const res = await tasksRouter.request(`/tasks?eventId=${EVENT_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ eventId: string | null; year: number | null }> };
    expect(body.data[0]).toMatchObject({ eventId: EVENT_ID, year: null });
    expect(listTasksMock).toHaveBeenCalledWith(ORG, expect.objectContaining({ eventId: EVENT_ID }));
  });
});

describe("GET /tasks/:id", () => {
  it("returns a task", async () => {
    getTaskByIdMock.mockResolvedValueOnce(taskRow());
    const res = await tasksRouter.request(`/tasks/${TASK_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string };
    expect(body.id).toBe(TASK_ID);
    expect(getTaskByIdMock).toHaveBeenCalledWith(TASK_ID, ORG);
  });

  it("returns 404 when the task isn't in the org", async () => {
    getTaskByIdMock.mockResolvedValueOnce(undefined);
    const res = await tasksRouter.request(`/tasks/${TASK_ID}`, { headers: AUTH_HEADER });
    expect(res.status).toBe(404);
  });
});
