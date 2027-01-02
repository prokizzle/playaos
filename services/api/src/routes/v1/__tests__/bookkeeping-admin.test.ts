import type { MiddlewareHandler } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MemberContext } from "../../../middleware/member-auth";

const h = vi.hoisted(() => ({
  runBookkeepingOperation: vi.fn(),
  member: { role: "admin", status: "active" } as Pick<MemberContext, "role" | "status">,
}));

const ORG = "11111111-1111-4111-8111-111111111111";

// The key and member token are stubbed so the test pins the route's own gate: dues:write plus
// requireAdminMember (profile role admin or super_admin). Admin sub-roles such as scholarship
// live in the portal profile's adminRoles; a member-role token never passes.
vi.mock("../../../middleware/with-api-key", () => ({
  withApiKeyAndMember: (): MiddlewareHandler[] => [
    async (c, next) => {
      c.set("apiKey", { orgId: ORG, keyId: "key-1", scopes: ["dues:write"], rateLimitPerMinute: null });
      const member: MemberContext = {
        profileId: "33333333-3333-4333-8333-333333333333",
        supabaseUserId: "sb-1",
        email: "a@example.com",
        ...h.member,
      };
      c.set("member", member);
      await next();
    },
  ],
}));

vi.mock("@playa-os/portal-data/settings/bookkeeping-admin", async (original) => ({
  ...(await original<typeof import("@playa-os/portal-data/settings/bookkeeping-admin")>()),
  runBookkeepingOperation: h.runBookkeepingOperation,
}));

const { bookkeepingAdminRouter } = await import("../bookkeeping-admin");
const { errorHandler } = await import("../../../middleware/error-handler");

bookkeepingAdminRouter.onError(errorHandler);

const OPERATIONS = [
  { action: "close", year: 2026 },
  { action: "rollover", year: 2026 },
  { action: "resync", year: 2026 },
  { action: "lessons", year: 2026, text: "notes" },
  { action: "activate", year: 2027 },
  { action: "close", year: 2026, startNext: true },
] as const;

function post(body: unknown) {
  return bookkeepingAdminRouter.request("/admin/bookkeeping/operations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /admin/bookkeeping/operations gate", () => {
  beforeEach(() => {
    h.runBookkeepingOperation.mockReset();
    h.runBookkeepingOperation.mockResolvedValue({ year: 2026, status: "finalized", events: [] });
  });

  it.each(OPERATIONS)("refuses a non-admin member on $action and runs nothing", async (operation) => {
    h.member = { role: "member", status: "active" };

    const res = await post(operation);

    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toMatchObject({ error: "Admin role required" });
    expect(h.runBookkeepingOperation).not.toHaveBeenCalled();
  });

  it("runs the operation for an active admin", async () => {
    h.member = { role: "admin", status: "active" };

    const res = await post(OPERATIONS[2]);

    expect(res.status).toBe(200);
    expect(h.runBookkeepingOperation).toHaveBeenCalledWith(ORG, OPERATIONS[2]);
  });

  it.each(OPERATIONS.slice(4))("passes $action to the lifecycle for an active admin", async (operation) => {
    h.member = { role: "admin", status: "active" };

    expect((await post(operation)).status).toBe(200);
    expect(h.runBookkeepingOperation).toHaveBeenCalledWith(ORG, operation);
  });

  it("answers 409 when another year is active, and 404 for an unknown year", async () => {
    h.member = { role: "admin", status: "active" };
    const { SettingsError } = await import("@playa-os/portal-data/settings/admin");
    h.runBookkeepingOperation.mockRejectedValueOnce(new SettingsError("conflict", "Year 2026 is already active."));
    h.runBookkeepingOperation.mockRejectedValueOnce(new SettingsError("not_found", "Camp year 2027 not found"));

    expect((await post(OPERATIONS[4])).status).toBe(409);
    expect((await post(OPERATIONS[4])).status).toBe(404);
  });

  it("refuses a startNext past the last year the operations accept", async () => {
    h.member = { role: "admin", status: "active" };

    expect((await post({ action: "close", year: 2100, startNext: true })).status).toBe(400);
    expect(h.runBookkeepingOperation).not.toHaveBeenCalled();
  });

  it("refuses startNext on any other action", async () => {
    h.member = { role: "admin", status: "active" };

    expect((await post({ action: "activate", year: 2027, startNext: true })).status).toBe(400);
    expect(h.runBookkeepingOperation).not.toHaveBeenCalled();
  });

  it("answers 409 with the refusal when close meets a year the importer provisioned (playa-0i3qp.11.5.13)", async () => {
    h.member = { role: "admin", status: "active" };
    const { SettingsError } = await import("@playa-os/portal-data/settings/admin");
    const { unverifiedImportedYearMessage } = await import("@playa-os/portal-data/settings/camp-year-import-intent");
    h.runBookkeepingOperation.mockRejectedValue(new SettingsError("conflict", unverifiedImportedYearMessage(2026)));

    const res = await post(OPERATIONS[0]);

    expect(res.status).toBe(409);
    await expect(res.json()).resolves.toMatchObject({ error: unverifiedImportedYearMessage(2026) });
  });
});
