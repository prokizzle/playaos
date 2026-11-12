// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/platform-auth", () => ({
  requirePlatformUser: vi.fn(async () => ({ id: "user-1" })),
  requireOrgAccess: vi.fn(async () => ({ id: "org-1", name: "Camp", slug: "camp" })),
}));
vi.mock("@/lib/migration-runs", () => ({ listRuns: vi.fn(), clearStuckRun: vi.fn() }));
const logError = vi.fn();
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: (...args: unknown[]) => logError(...args) }));

import { clearStuckRun, listRuns } from "@/lib/migration-runs";
import { requireOrgAccess } from "@/lib/platform-auth";

import { clearStuckImport, listImportRuns } from "./runs-action";

const RUN = "7d1e8c1a-4b7e-4f0a-9a36-2f1f5b1c9e01";

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireOrgAccess).mockResolvedValue({ id: "org-1", name: "Camp", slug: "camp" } as never);
});

describe("listImportRuns", () => {
  it("lists the org's runs for a platform admin of it", async () => {
    vi.mocked(listRuns).mockResolvedValue({ runs: [], now: "2026-11-12T10:00:00.000Z" });
    await expect(listImportRuns("org-1")).resolves.toEqual({ ok: true, runs: [], now: "2026-11-12T10:00:00.000Z" });
    expect(listRuns).toHaveBeenCalledWith("org-1");
  });

  it("refuses without org access and reads nothing", async () => {
    vi.mocked(requireOrgAccess).mockResolvedValue(null);
    await expect(listImportRuns("org-1")).resolves.toEqual({
      ok: false,
      error: "You don't have access to this organization.",
    });
    expect(listRuns).not.toHaveBeenCalled();
  });

  it("logs a failed read and returns a message, not the error", async () => {
    vi.mocked(listRuns).mockRejectedValue(new Error("connection reset"));
    await expect(listImportRuns("org-1")).resolves.toEqual({
      ok: false,
      error: "The run history could not be loaded. Try again.",
    });
    expect(logError).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ action: "migrationRuns.list" }));
  });
});

describe("clearStuckImport", () => {
  it("clears as the acting platform user", async () => {
    vi.mocked(clearStuckRun).mockResolvedValue("cleared");
    await expect(clearStuckImport("org-1", { runId: RUN })).resolves.toEqual({ ok: true, outcome: "cleared" });
    expect(clearStuckRun).toHaveBeenCalledWith("org-1", RUN, "user-1");
  });

  it("refuses a malformed run id and without org access", async () => {
    await expect(clearStuckImport("org-1", { runId: "not-a-uuid" })).resolves.toEqual({
      ok: false,
      error: "The request was malformed.",
    });
    vi.mocked(requireOrgAccess).mockResolvedValue(null);
    await expect(clearStuckImport("org-1", { runId: RUN })).resolves.toMatchObject({ ok: false });
    expect(clearStuckRun).not.toHaveBeenCalled();
  });

  it("logs a failed clear and says nothing changed", async () => {
    vi.mocked(clearStuckRun).mockRejectedValue(new Error("lock timeout"));
    await expect(clearStuckImport("org-1", { runId: RUN })).resolves.toEqual({
      ok: false,
      error: "The run could not be cleared. Nothing was changed; try again.",
    });
    expect(logError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "migrationRuns.clear" }),
    );
  });
});
