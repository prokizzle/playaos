import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Admin unsure-travel-date roster (ADR-132). High-risk paths:
 * - every action checks the operations role before any read or write;
 * - getUnsureDateMembers reads the scope the page rendered (a bound token), never the live cookie;
 * - an operations delegate (role "member") is scoped as an admin of their own org;
 * - sendDateNudge refuses cross-org member ids (NotFoundError).
 */

const ORG_ID = "org-unsure-1";
const EVENT_SCOPE = { kind: "event", event: { id: "event-a", name: "Event A" }, year: 2026 };

const h = vi.hoisted(() => ({
  mockRequireAdminContext: vi.fn(),
  mockHasAdminRole: vi.fn(),
  mockResolveScope: vi.fn(),
  mockListMembers: vi.fn(),
  mockFindFirst: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { profiles: { findFirst: h.mockFindFirst } } },
}));
vi.mock("@playa-os/portal-auth/context", () => ({ requireAdminContext: h.mockRequireAdminContext }));
vi.mock("@playa-os/portal-auth/roles", () => ({ hasAdminRole: h.mockHasAdminRole }));
vi.mock("@/lib/request-event-scope", () => ({ resolveRenderedEventScope: h.mockResolveScope }));
vi.mock("@playa-os/portal-data/queries/event-logistics", () => ({ listUnsureDateMembers: h.mockListMembers }));

vi.mock("@playa-os/portal-infra/errors/handler", () => ({
  withErrorHandling: async (fn: () => Promise<unknown>) => {
    try {
      return { success: true, data: await fn() };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        code: (error as { code?: string }).code,
      };
    }
  },
}));

const { ForbiddenError } = await import("@playa-os/portal-infra/errors/errors");
const { getUnsureDateMembers, sendBulkDateNudges, sendDateNudge } = await import("./actions");

beforeEach(() => {
  vi.clearAllMocks();
  h.mockRequireAdminContext.mockResolvedValue({ orgId: ORG_ID, profileId: "admin-1", role: "admin" });
  h.mockHasAdminRole.mockResolvedValue(true);
  h.mockResolveScope.mockResolvedValue(EVENT_SCOPE);
  h.mockListMembers.mockResolvedValue([]);
  h.mockFindFirst.mockResolvedValue(null);
});

describe("getUnsureDateMembers", () => {
  it("lists the members of the rendered event scope", async () => {
    const member = {
      id: "p-1",
      email: "a@example.com",
      first_name: "Ann",
      name: "Ann A",
      arrival_date: null,
      departure_date: null,
    };
    h.mockListMembers.mockResolvedValueOnce([member]);

    const result = await getUnsureDateMembers("event-a");

    expect(result).toEqual({ success: true, data: [member] });
    expect(h.mockHasAdminRole).toHaveBeenCalledWith("operations");
    expect(h.mockResolveScope).toHaveBeenCalledWith(
      { orgId: ORG_ID, profileId: "admin-1", role: "admin" },
      "event-a",
      "manage",
      { access: "read" },
    );
    expect(h.mockListMembers).toHaveBeenCalledWith(ORG_ID, EVENT_SCOPE);
  });

  it("scopes an operations delegate as an admin of their own org", async () => {
    h.mockRequireAdminContext.mockResolvedValueOnce({ orgId: ORG_ID, profileId: "delegate-1", role: "member" });

    const result = await getUnsureDateMembers("event-a");

    expect(result.success).toBe(true);
    expect(h.mockResolveScope).toHaveBeenCalledWith(
      { orgId: ORG_ID, profileId: "delegate-1", role: "admin" },
      "event-a",
      "manage",
      { access: "read" },
    );
  });

  it("is FORBIDDEN without the operations role, before resolving the scope or reading", async () => {
    h.mockRequireAdminContext.mockResolvedValueOnce({ orgId: ORG_ID, profileId: "delegate-1", role: "member" });
    h.mockHasAdminRole.mockResolvedValueOnce(false);

    const result = await getUnsureDateMembers("event-a");

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(h.mockResolveScope).not.toHaveBeenCalled();
    expect(h.mockListMembers).not.toHaveBeenCalled();
  });

  it("rejects a token that no longer resolves to an accessible scope", async () => {
    h.mockResolveScope.mockRejectedValueOnce(new ForbiddenError("Event is not available"));

    const result = await getUnsureDateMembers("event-gone");

    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(h.mockListMembers).not.toHaveBeenCalled();
  });
});

describe("sendDateNudge", () => {
  it("rejects a member outside the caller's org", async () => {
    const result = await sendDateNudge("foreign-user");
    expect(result.success).toBe(false);
    expect(h.mockFindFirst).toHaveBeenCalledTimes(1);
  });

  it("accepts a member of the caller's org", async () => {
    h.mockFindFirst.mockResolvedValueOnce({ id: "user-1" });
    const result = await sendDateNudge("user-1");
    expect(result.success).toBe(true);
  });

  it("is FORBIDDEN without the operations role, before the member lookup", async () => {
    h.mockHasAdminRole.mockResolvedValueOnce(false);
    const result = await sendDateNudge("user-1");
    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(h.mockFindFirst).not.toHaveBeenCalled();
  });
});

describe("sendBulkDateNudges", () => {
  it("checks the operations role before the empty-array early return", async () => {
    h.mockHasAdminRole.mockResolvedValueOnce(false);
    const result = await sendBulkDateNudges([]);
    expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
    expect(h.mockRequireAdminContext).toHaveBeenCalledTimes(1);
  });

  it("returns zero counts for an operations caller", async () => {
    await expect(sendBulkDateNudges(["user-1"])).resolves.toEqual({ success: true, data: { sent: 0, failed: 0 } });
  });
});
