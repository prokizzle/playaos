// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/platform-auth", () => ({
  requirePlatformUser: vi.fn(async () => ({ id: "user-1" })),
  requireOrgAccess: vi.fn(async () => ({ id: "org-1", name: "Camp", slug: "camp" })),
}));
vi.mock("@/lib/migration-origin", () => ({ recordOrgOrigin: vi.fn() }));
vi.mock("@/lib/migration-session", () => ({ openMigrationSession: vi.fn() }));
vi.mock("@/lib/migration-source", () => ({
  normalizeSourceUrl: vi.fn((url: string) => (url.startsWith("https://") ? url : null)),
  verifyServiceRoleKey: vi.fn(async () => ({ ok: true })),
}));
const logError = vi.fn();
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: (...args: unknown[]) => logError(...args) }));

import { recordOrgOrigin } from "@/lib/migration-origin";
import { openMigrationSession } from "@/lib/migration-session";
import { verifyServiceRoleKey } from "@/lib/migration-source";
import { requireOrgAccess } from "@/lib/platform-auth";

import { recordOrgOriginAction } from "./origin-action";

const ORIGIN = "https://source-a.supabase.co";
const session = { orgId: "org-1", projectUrl: ORIGIN, serviceRoleKey: "svc" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireOrgAccess).mockResolvedValue({ id: "org-1", name: "Camp", slug: "camp" } as never);
  vi.mocked(openMigrationSession).mockResolvedValue(session as never);
  vi.mocked(verifyServiceRoleKey).mockResolvedValue({ ok: true });
});

describe("recordOrgOriginAction", () => {
  it("records the session's verified project as the acting platform user", async () => {
    vi.mocked(recordOrgOrigin).mockResolvedValue({ ok: true, outcome: "recorded", origin: ORIGIN });

    await expect(recordOrgOriginAction("org-1", { sessionHandle: "h" })).resolves.toEqual({
      ok: true,
      outcome: "recorded",
      origin: ORIGIN,
    });
    expect(verifyServiceRoleKey).toHaveBeenCalledWith(ORIGIN, "svc");
    expect(recordOrgOrigin).toHaveBeenCalledWith("org-1", ORIGIN, "user-1");
  });

  it("refuses without org access, a session for another org, or a key that is not service-role", async () => {
    vi.mocked(requireOrgAccess).mockResolvedValueOnce(null);
    await expect(recordOrgOriginAction("org-1", { sessionHandle: "h" })).resolves.toMatchObject({
      ok: false,
      outcome: "error",
    });

    vi.mocked(openMigrationSession).mockResolvedValueOnce({ ...session, orgId: "org-2" } as never);
    await expect(recordOrgOriginAction("org-1", { sessionHandle: "h" })).resolves.toMatchObject({
      error: expect.stringContaining("session has expired"),
    });

    vi.mocked(verifyServiceRoleKey).mockResolvedValueOnce({
      ok: false,
      reason: "source_key_not_service_role",
      error: "Use the service role key.",
    });
    await expect(recordOrgOriginAction("org-1", { sessionHandle: "h" })).resolves.toEqual({
      ok: false,
      outcome: "error",
      error: "Use the service role key.",
    });
    expect(recordOrgOrigin).not.toHaveBeenCalled();
  });

  it("refuses a malformed request before any check", async () => {
    await expect(recordOrgOriginAction("org-1", { sessionHandle: "" })).resolves.toMatchObject({ outcome: "error" });
    expect(openMigrationSession).not.toHaveBeenCalled();
  });

  it("logs a failure and returns a message, not the error", async () => {
    vi.mocked(recordOrgOrigin).mockRejectedValue(new Error("db down"));

    await expect(recordOrgOriginAction("org-1", { sessionHandle: "h" })).resolves.toEqual({
      ok: false,
      outcome: "error",
      error: "The source project could not be recorded. Nothing was changed; try again.",
    });
    expect(logError).toHaveBeenCalled();
  });
});
