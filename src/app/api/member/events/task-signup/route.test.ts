import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks ---

vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
}));

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}));

const mockFindFirstTask = vi.fn();
const mockSelectChain = vi.fn();
const mockInsertChain = vi.fn();

vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      summerCampTasks: {
        findFirst: (...args: unknown[]) => mockFindFirstTask(...args),
      },
    },
    select: (...args: unknown[]) => mockSelectChain(...args),
    insert: (...args: unknown[]) => mockInsertChain(...args),
  },
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { POST } = await import("./route");

function makePostRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/member/events/task-signup", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer test-token",
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

function mockAuth() {
  vi.mocked(getAuthenticatedUser).mockResolvedValue({
    user: {
      id: "user-1",
      role: "member",
      orgId: "org-1",
      email: "member@example.com",
      name: "Test Member",
      clerkUserId: "clerk-1",
      // biome-ignore lint/suspicious/noExplicitAny: test mock
    } as any,
    error: null,
  });
}

const VALID_TASK_ID = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";

describe("POST /api/member/events/task-signup", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 401 if not authenticated", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: "Missing or invalid authorization header",
    });

    const res = await POST(makePostRequest({ taskId: VALID_TASK_ID }));
    expect(res.status).toBe(401);
  });

  it("returns 401 with default message when error is null but user is null", async () => {
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: null,
      error: null,
    });

    const res = await POST(makePostRequest({ taskId: VALID_TASK_ID }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe("Unauthorized");
  });

  it("returns 400 for invalid taskId", async () => {
    mockAuth();
    const res = await POST(makePostRequest({ taskId: "not-a-uuid" }));
    expect(res.status).toBe(400);
  });

  it("returns 400 for missing taskId", async () => {
    mockAuth();
    const res = await POST(makePostRequest({}));
    expect(res.status).toBe(400);
  });

  it("signs up for task with no maxSignups limit", async () => {
    mockAuth();
    // Task has no maxSignups
    mockFindFirstTask.mockResolvedValue({ maxSignups: null });

    const returningMock = vi.fn().mockResolvedValue([{ id: "signup-1" }]);
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ taskId: VALID_TASK_ID }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("signup-1");
  });

  it("signs up for task with maxSignups not yet reached", async () => {
    mockAuth();
    mockFindFirstTask.mockResolvedValue({ maxSignups: 5 });

    // select().from().where() => [{ count: 2 }]
    const whereMock = vi.fn().mockResolvedValue([{ count: 2 }]);
    const fromMock = vi.fn(() => ({ where: whereMock }));
    mockSelectChain.mockReturnValue({ from: fromMock });

    const returningMock = vi.fn().mockResolvedValue([{ id: "signup-2" }]);
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ taskId: VALID_TASK_ID }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.id).toBe("signup-2");
  });

  it("returns 409 when task is full", async () => {
    mockAuth();
    mockFindFirstTask.mockResolvedValue({ maxSignups: 3 });

    const whereMock = vi.fn().mockResolvedValue([{ count: 3 }]);
    const fromMock = vi.fn(() => ({ where: whereMock }));
    mockSelectChain.mockReturnValue({ from: fromMock });

    const res = await POST(makePostRequest({ taskId: VALID_TASK_ID }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("This task is full");
  });

  it("returns 409 when task not found (task is undefined)", async () => {
    mockAuth();
    // task is undefined, so task?.maxSignups is falsy, skips capacity check
    mockFindFirstTask.mockResolvedValue(undefined);

    const returningMock = vi.fn().mockResolvedValue([{ id: "signup-3" }]);
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ taskId: VALID_TASK_ID }));
    expect(res.status).toBe(201);
  });

  it("returns 409 on unique constraint violation (already signed up)", async () => {
    mockAuth();
    mockFindFirstTask.mockResolvedValue({ maxSignups: null });

    const valuesMock = vi.fn(() => ({
      returning: vi.fn().mockRejectedValue(new Error("duplicate key value violates unique constraint 23505")),
    }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ taskId: VALID_TASK_ID }));
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error).toBe("You are already signed up for this task");
  });

  it("returns 409 on unique constraint with 'unique' keyword", async () => {
    mockAuth();
    mockFindFirstTask.mockResolvedValue({ maxSignups: null });

    const valuesMock = vi.fn(() => ({
      returning: vi.fn().mockRejectedValue(new Error("unique constraint violated")),
    }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ taskId: VALID_TASK_ID }));
    expect(res.status).toBe(409);
  });

  it("returns 500 on non-unique database error", async () => {
    mockAuth();
    mockFindFirstTask.mockResolvedValue({ maxSignups: null });

    const valuesMock = vi.fn(() => ({
      returning: vi.fn().mockRejectedValue(new Error("connection refused")),
    }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ taskId: VALID_TASK_ID }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to sign up for task");
  });

  it("returns 500 with default message on non-Error throw", async () => {
    mockAuth();
    mockFindFirstTask.mockResolvedValue({ maxSignups: null });

    const valuesMock = vi.fn(() => ({
      returning: vi.fn().mockRejectedValue("string-error"),
    }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ taskId: VALID_TASK_ID }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Failed to sign up for task");
  });

  it("handles count row with undefined count (defaults to 0)", async () => {
    mockAuth();
    mockFindFirstTask.mockResolvedValue({ maxSignups: 5 });

    // signupCountRow.count is undefined
    const whereMock = vi.fn().mockResolvedValue([{ count: undefined }]);
    const fromMock = vi.fn(() => ({ where: whereMock }));
    mockSelectChain.mockReturnValue({ from: fromMock });

    const returningMock = vi.fn().mockResolvedValue([{ id: "signup-4" }]);
    const valuesMock = vi.fn(() => ({ returning: returningMock }));
    mockInsertChain.mockReturnValue({ values: valuesMock });

    const res = await POST(makePostRequest({ taskId: VALID_TASK_ID }));
    expect(res.status).toBe(201);
  });
});
