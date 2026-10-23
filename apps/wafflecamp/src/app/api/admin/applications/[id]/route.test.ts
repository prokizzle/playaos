import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Locks in the two guarantees this route gained when migration 00296 broke it:
 *
 *  1. The profile write goes through the SERVICE client, not the caller's. It
 *     writes `role` and `status`, which 00296 revoked from `authenticated` — so
 *     using the caller's client fails with 42501 for every decision.
 *  2. A failed profile write is NOT swallowed. It previously logged and returned
 *     200, which is why the breakage went unnoticed; it must now surface as 500.
 */

const mockServiceFrom = vi.fn();
const mockUserFrom = vi.fn();

vi.mock("@/lib/api/auth", () => ({
  getAuthenticatedUser: vi.fn(),
  apiError: (message: string, status: number) =>
    new Response(JSON.stringify({ error: message }), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  apiSuccess: <T>(data: T, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } }),
}));

vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn() }));
vi.mock("@/lib/contracts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/contracts")>();
  return {
    ...actual,
    assertApplicationProfileSync: vi.fn(),
  };
});
vi.mock("@/lib/queries/camp-years", () => ({ upsertCampYear: vi.fn(async () => ({ error: null })) }));

vi.mock("@/lib/queries", () => ({
  ADMIN_LEVEL_ROLES: ["admin", "super_admin"],
  hasProfileRole: vi.fn(async () => true),
  getProfileById: vi.fn(async () => ({ data: { role: "admin", name: "Admin" }, error: null })),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServiceClient: () => ({ from: mockServiceFrom }),
}));

const { getAuthenticatedUser } = await import("@/lib/api/auth");
const { POST } = await import("./route");

function makeRequest(body: Record<string, unknown>): NextRequest {
  return new Request("http://localhost/api/admin/applications/app-1", {
    method: "POST",
    headers: { Authorization: "Bearer t", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

const params = Promise.resolve({ id: "app-1" });

/** Chain stub whose terminal `.eq()` resolves to the supplied result. */
function chain(result: { data?: unknown; error?: unknown }) {
  const c: Record<string, unknown> = {};
  c.select = () => c;
  c.update = () => c;
  c.insert = async () => ({ error: null });
  c.eq = () => c;
  c.single = async () => result;
  // `.update(...).eq(...)` is awaited directly, so the chain has to be thenable.
  // biome-ignore lint/suspicious/noThenProperty: mock Supabase thenable chain
  (c as { then?: unknown }).then = (resolve: (v: unknown) => void) => Promise.resolve(result).then(resolve);
  return c;
}

describe("POST /api/admin/applications/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getAuthenticatedUser).mockResolvedValue({
      user: { id: "admin-1" },
      supabase: { from: mockUserFrom },
      error: null,
    } as unknown as Awaited<ReturnType<typeof getAuthenticatedUser>>);
  });

  it("writes the profile through the service client, not the caller's", async () => {
    // The whole point: `supabase` from getAuthenticatedUser runs as `authenticated`,
    // which 00296 revoked role/status from. The profile write must not use it.
    const profilesTouchedBy: string[] = [];
    mockUserFrom.mockImplementation((table: string) => {
      if (table === "profiles") profilesTouchedBy.push("user-client");
      return chain({ data: { id: "app-1", status: "pending", user_id: "u-1", interviewer_notes: [] }, error: null });
    });
    mockServiceFrom.mockImplementation((table: string) => {
      if (table === "profiles") profilesTouchedBy.push("service-client");
      return chain({ error: null });
    });

    const res = await POST(makeRequest({ action: "approve" }), { params });

    expect(res.status).toBe(200);
    expect(profilesTouchedBy).toContain("service-client");
    expect(profilesTouchedBy).not.toContain("user-client");
  });

  it("returns 500 rather than swallowing a failed profile write", async () => {
    mockUserFrom.mockImplementation(() =>
      chain({ data: { id: "app-1", status: "pending", user_id: "u-1", interviewer_notes: [] }, error: null }),
    );
    mockServiceFrom.mockImplementation((table: string) =>
      table === "profiles"
        ? chain({ error: { message: "permission denied for table profiles" } })
        : chain({ error: null }),
    );

    const res = await POST(makeRequest({ action: "approve" }), { params });
    const body = (await res.json()) as { error?: string };

    // Previously this logged and fell through to 200, which is exactly how the
    // 00296 breakage stayed invisible in production.
    expect(res.status).toBe(500);
    expect(body.error).toMatch(/profile was not/i);
  });

  // NOT covered here: that a failed profile write still writes an audit row
  // (route.ts `auditPartialFailure`). The assertion needs the audit insert
  // observed on the *user* client while the profile write fails on the *service*
  // client, and I could not get that wiring right without weakening the mock to
  // the point where it would pass regardless. Left uncovered and stated, rather
  // than shipped as a test that cannot fail.
});
