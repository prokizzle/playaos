// @vitest-environment node
/**
 * "Record source project" (playa-0i3qp.11.5.13 PR 2b): it binds an unbound org with imported rows,
 * refuses an org that already has an origin (never rebinding), and stores the action on the run.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  bound: null as string | null,
  hasRows: true,
  projects: new Map<number, string>(),
  held: false,
  lost: false,
  summaries: [] as unknown[],
  calls: [] as string[],
}));

vi.mock("@playa-os/db", () => ({
  dbAdmin: { transaction: vi.fn(async (work: (tx: unknown) => unknown) => work({ tx: true })) },
}));
const logError = vi.fn();
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: (...args: unknown[]) => logError(...args) }));
const recordMappings = vi.fn(async () => undefined);
vi.mock("./migration-id-map", () => ({
  hasMappings: vi.fn(async () => state.hasRows),
  recordMappings: (...args: unknown[]) => recordMappings(...(args as [])),
}));
vi.mock("./migration-provenance", () => ({
  ORG_SOURCE_KEY: "migration:org_source",
  loadOrgOrigin: vi.fn(async () => state.bound),
  loadSourceProjects: vi.fn(async () => state.projects),
}));
vi.mock("./migration-lease", () => {
  class LeaseHeldError extends Error {}
  class LeaseLostError extends Error {}
  return {
    LeaseHeldError,
    LeaseLostError,
    withRun: vi.fn(
      async (
        options: { summarize(result: unknown): unknown; holder: string; kind: string; year: number | null },
        work: (run: { fence(tx: unknown): Promise<void> }) => Promise<unknown>,
      ) => {
        if (state.held) throw new LeaseHeldError("held");
        const result = await work({
          fence: async () => {
            state.calls.push("fence");
            if (state.lost) throw new LeaseLostError("run-1");
          },
        });
        state.summaries.push({
          holder: options.holder,
          kind: options.kind,
          year: options.year,
          ...(options.summarize(result) as object),
        });
        return result;
      },
    ),
  };
});

import { recordOrgOrigin } from "./migration-origin";

const ORG = "org-1";
const ORIGIN = "https://source-a.supabase.co";

beforeEach(() => {
  state.bound = null;
  state.hasRows = true;
  state.projects = new Map();
  state.held = false;
  state.lost = false;
  state.summaries = [];
  state.calls = [];
  vi.clearAllMocks();
});

describe("recordOrgOrigin", () => {
  it("binds an org with imported rows and no origin, and records who did it on the run", async () => {
    state.projects = new Map([[2025, ORIGIN]]);

    await expect(recordOrgOrigin(ORG, ORIGIN, "platform-user-1")).resolves.toEqual({
      ok: true,
      outcome: "recorded",
      origin: ORIGIN,
    });
    expect(state.calls).toEqual(["fence"]);
    expect(recordMappings).toHaveBeenCalledWith({ tx: true }, ORG, [
      { sourceTable: "migration:org_source", sourceUuid: ORIGIN, targetId: ORG },
    ]);
    expect(state.summaries).toEqual([
      {
        holder: "platform-user-1",
        kind: "import",
        year: null,
        status: "done",
        summary: { action: "record_origin", origin: ORIGIN, outcome: "recorded" },
      },
    ]);
  });

  it("refuses an org that already has an origin, even the connected one, and never rebinds", async () => {
    for (const bound of [ORIGIN, "https://source-b.supabase.co"]) {
      state.bound = bound;
      await expect(recordOrgOrigin(ORG, ORIGIN, "u")).resolves.toEqual({
        ok: false,
        outcome: "origin_recorded",
        recorded: bound,
      });
    }
    expect(recordMappings).not.toHaveBeenCalled();
    expect(state.summaries).toMatchObject([
      { summary: { outcome: "origin_recorded" } },
      { summary: { outcome: "origin_recorded" } },
    ]);
  });

  it("refuses an org with nothing imported: its first import records the origin", async () => {
    state.hasRows = false;

    await expect(recordOrgOrigin(ORG, ORIGIN, "u")).resolves.toEqual({ ok: false, outcome: "nothing_imported" });
    expect(recordMappings).not.toHaveBeenCalled();
  });

  it("refuses when an imported year recorded another project", async () => {
    state.projects = new Map([
      [2025, ORIGIN],
      [2026, "https://source-b.supabase.co"],
    ]);

    await expect(recordOrgOrigin(ORG, ORIGIN, "u")).resolves.toEqual({
      ok: false,
      outcome: "source_project_mismatch",
      recorded: "https://source-b.supabase.co",
    });
    expect(recordMappings).not.toHaveBeenCalled();
  });

  it("answers busy while another run holds the lease, and lease_lost when its run was cleared", async () => {
    state.held = true;
    await expect(recordOrgOrigin(ORG, ORIGIN, "u")).resolves.toEqual({ ok: false, outcome: "busy" });

    state.held = false;
    state.lost = true;
    await expect(recordOrgOrigin(ORG, ORIGIN, "u")).resolves.toEqual({ ok: false, outcome: "lease_lost" });
    expect(recordMappings).not.toHaveBeenCalled();
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs and rethrows an unexpected failure", async () => {
    recordMappings.mockRejectedValueOnce(new Error("db down"));

    await expect(recordOrgOrigin(ORG, ORIGIN, "u")).rejects.toThrow("db down");
    expect(logError).toHaveBeenCalledWith(expect.any(Error), {
      action: "migrationOrigin.record",
      extra: { orgId: ORG },
    });
  });
});
