// @vitest-environment node
import type { NextRequest } from "next/server";

import { beforeEach, describe, expect, it, vi } from "vitest";

import type { MappingPlan } from "@/lib/migration-mapping-types";
import type { ProgressEvent, RunMigrationOptions } from "@/lib/migration-runner";

vi.mock("@/lib/platform-auth", () => ({
  getPlatformUser: vi.fn().mockResolvedValue({ id: "user-1", email: "a@b.co", firstName: "A", lastName: "B" }),
  requireOrgAccess: vi.fn().mockResolvedValue({ id: "org-1", name: "Camp", slug: "camp" }),
}));

vi.mock("@/lib/migration-session", () => ({
  openMigrationSession: vi.fn().mockResolvedValue({
    orgId: "org-1",
    projectUrl: "https://abcd.supabase.co",
    serviceRoleKey: "svc",
  }),
}));

vi.mock("@/lib/migration-execute", () => ({ createRunnerPorts: vi.fn(() => ({})) }));

vi.mock("@/lib/migration-source", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/migration-source")>()),
  verifyServiceRoleKey: vi.fn(async () => ({ ok: true })),
}));

const lease = vi.hoisted(() => ({
  fence: vi.fn(),
  close: vi.fn(async () => undefined),
  signal: new AbortController().signal,
}));
vi.mock("@/lib/migration-lease", () => ({
  openRun: vi.fn(async () => ({ runId: "run-1", ...lease })),
  failureSummary: () => ({ error: "unexpected" }),
}));

vi.mock("@/lib/migration-runner", () => ({
  runMigration: vi.fn(async (_plan: MappingPlan, _orgId: string, _ports: unknown, opts: RunMigrationOptions) => {
    opts.onProgress?.({ type: "run_started", tables: [{ targetTable: "profiles", sourceTable: "members" }] });
    opts.onProgress?.({
      type: "table_done",
      result: { targetTable: "profiles", sourceTable: "members", read: 1, inserted: 1, skipped: 0, status: "done" },
    });
    opts.onProgress?.({ type: "run_done", result: { tables: [] } });
    return {
      tables: [{ targetTable: "profiles", sourceTable: "members", read: 1, inserted: 1, skipped: 0, status: "done" }],
    };
  }),
}));

import { createRunnerPorts } from "@/lib/migration-execute";
import { openRun } from "@/lib/migration-lease";
import { RunPrerequisiteError } from "@/lib/migration-run-errors";
import { runMigration } from "@/lib/migration-runner";
import { openMigrationSession } from "@/lib/migration-session";
import { verifyServiceRoleKey } from "@/lib/migration-source";
import { getPlatformUser, requireOrgAccess } from "@/lib/platform-auth";

import { maxDuration, POST } from "./route";

const PLAN: MappingPlan = {
  version: 1,
  sourceProfile: "wafw",
  unmappedSourcePolicy: "warn",
  tables: [
    {
      sourceTable: "members",
      targetTable: "profiles",
      enabled: true,
      idStrategy: { kind: "auto" },
      columns: [{ kind: "org_id", targetColumn: "org_id" }],
      fkRemaps: [],
    },
  ],
};

function req(body: unknown, { raw }: { raw?: string } = {}): NextRequest {
  return new Request("https://app.test/api/orgs/org-1/migration/execute", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: raw ?? JSON.stringify(body),
  }) as unknown as NextRequest;
}

const ctx = { params: Promise.resolve({ orgId: "org-1" }) };

/** Read every SSE `data:` line of a streamed response into parsed events. */
async function readEvents(res: Response): Promise<ProgressEvent[]> {
  const text = await res.text();
  return text
    .split("\n\n")
    .map((record) => record.split("\n").find((l) => l.startsWith("data:")))
    .filter((l): l is string => Boolean(l))
    .map((l) => JSON.parse(l.slice("data:".length).trim()) as ProgressEvent);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getPlatformUser).mockResolvedValue({ id: "user-1", email: "a@b.co", firstName: "A", lastName: "B" });
  vi.mocked(requireOrgAccess).mockResolvedValue({ id: "org-1", name: "Camp", slug: "camp" });
  vi.mocked(openMigrationSession).mockResolvedValue({
    orgId: "org-1",
    projectUrl: "https://abcd.supabase.co",
    serviceRoleKey: "svc",
  });
});

describe("POST /api/orgs/[orgId]/migration/execute", () => {
  it("401s when not signed in", async () => {
    vi.mocked(getPlatformUser).mockResolvedValue(null);
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    expect(res.status).toBe(401);
  });

  it("403s without org access", async () => {
    vi.mocked(requireOrgAccess).mockResolvedValue(null);
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    expect(res.status).toBe(403);
  });

  it("400s on non-JSON body", async () => {
    const res = await POST(req(undefined, { raw: "not json" }), ctx);
    expect(res.status).toBe(400);
  });

  it("400s on a malformed body", async () => {
    const res = await POST(req({ sessionHandle: "h" }), ctx);
    expect(res.status).toBe(400);
  });

  it("401s when the session handle doesn't match the org", async () => {
    vi.mocked(openMigrationSession).mockResolvedValue({
      orgId: "other-org",
      projectUrl: "https://abcd.supabase.co",
      serviceRoleKey: "svc",
    });
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    expect(res.status).toBe(401);
  });

  // Copilot 4550242101: connect verified the key, and the import re-checks it before any read.
  it.each([
    ["a restricted key", "The source key is not a service role key."],
    ["a probe that could not reach the source", "The source key could not be verified as a service role key."],
  ])("refuses %s with source_key_not_service_role, before the lease", async (_label, error) => {
    vi.mocked(verifyServiceRoleKey).mockResolvedValueOnce({ ok: false, reason: "source_key_not_service_role", error });
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    expect(res.status).toBe(403);
    await expect(res.json()).resolves.toEqual({ error, reason: "source_key_not_service_role" });
    expect(verifyServiceRoleKey).toHaveBeenCalledWith("https://abcd.supabase.co", "svc");
    expect(openRun).not.toHaveBeenCalled();
    expect(runMigration).not.toHaveBeenCalled();
  });

  it("streams the runner's progress events as SSE", async () => {
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const events = await readEvents(res);
    expect(events.map((e) => e.type)).toEqual(["run_started", "table_done", "run_done"]);
  });

  it("forwards `only` to the runner and the request signal to the ports", async () => {
    const res = await POST(req({ sessionHandle: "h", plan: PLAN, only: ["payments"] }), ctx);
    await res.text(); // drain the stream so the run completes

    expect(vi.mocked(runMigration)).toHaveBeenCalledWith(
      expect.anything(),
      "org-1",
      expect.anything(),
      expect.objectContaining({ only: new Set(["payments"]) }),
    );
    expect(vi.mocked(createRunnerPorts)).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: "org-1" }),
      expect.any(AbortSignal),
      lease.fence,
    );
  });

  it("409s without running anything while another run holds the org", async () => {
    vi.mocked(openRun).mockResolvedValueOnce(null);
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    expect(res.status).toBe(409);
    expect(vi.mocked(runMigration)).not.toHaveBeenCalled();
    expect(vi.mocked(openRun)).toHaveBeenCalledWith("org-1", "import", null, "user-1");
  });

  it("releases the run as done with counts only", async () => {
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    await res.text();
    expect(lease.close).toHaveBeenCalledWith("done", {
      tables: 1,
      errors: 0,
      read: 1,
      inserted: 1,
      skipped: 0,
      aborted: false,
    });
  });

  it("states the 300 s platform limit and starts no table after 240 s", async () => {
    expect(maxDuration).toBe(300);
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    await res.text();
    const { outOfTime } = vi.mocked(runMigration).mock.calls[0]?.[3] ?? {};
    now.mockReturnValue(1_000_000 + 239_999);
    expect(outOfTime?.()).toBe(false);
    now.mockReturnValue(1_000_000 + 240_000);
    expect(outOfTime?.()).toBe(true);
    now.mockRestore();
  });

  // Copilot round eleven: the 300 s limit counts from the request, so preflight spends the budget.
  it("counts the budget from the request, not from the runner's start", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    vi.mocked(verifyServiceRoleKey).mockImplementationOnce(async () => {
      now.mockReturnValue(1_000_000 + 200_000);
      return { ok: true };
    });
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    await res.text();
    const { outOfTime } = vi.mocked(runMigration).mock.calls[0]?.[3] ?? {};
    now.mockReturnValue(1_000_000 + 239_999);
    expect(outOfTime?.()).toBe(false);
    now.mockReturnValue(1_000_000 + 240_000);
    expect(outOfTime?.()).toBe(true);
    now.mockRestore();
  });

  it("releases the lease and starts no table when a slow preflight spent the budget", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    vi.mocked(openRun).mockImplementationOnce(async () => {
      now.mockReturnValue(1_000_000 + 240_000);
      return { runId: "run-1", ...lease } as never;
    });
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    now.mockRestore();

    expect(res.status).toBe(503);
    await expect(res.json()).resolves.toMatchObject({ reason: "preflight_budget_exhausted" });
    expect(lease.close).toHaveBeenCalledWith("failed", { error: "preflight_budget_exhausted" });
    expect(runMigration).not.toHaveBeenCalled();
  });

  it("releases a run that ran out of budget as done, naming what remains", async () => {
    vi.mocked(runMigration).mockResolvedValueOnce({
      tables: [{ targetTable: "profiles", sourceTable: "members", read: 1, inserted: 1, skipped: 0, status: "done" }],
      remaining: ["member_camp_years", "payments"],
    });
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    await res.text();
    expect(lease.close).toHaveBeenCalledWith(
      "done",
      expect.objectContaining({ outcome: "budget_exhausted", remaining: 2 }),
    );
  });

  // An import that left rows for a re-run is done but not clean: the row names them by code (#2512 review).
  it("records the incomplete tables by name and reason code, keeping the run done", async () => {
    vi.mocked(runMigration).mockResolvedValueOnce({
      tables: [
        { targetTable: "profiles", sourceTable: "members", read: 1, inserted: 1, skipped: 0, status: "done" },
        {
          targetTable: "fee_assignments",
          sourceTable: "fees",
          read: 2,
          inserted: 1,
          skipped: 1,
          status: "incomplete",
          unfinished: ["1 fee_assignments row(s) for 2072 were not imported: held."],
          incompleteReasons: ["camp_years_failed", "held_year"],
        },
      ],
    });
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    await res.text();
    expect(lease.close).toHaveBeenCalledWith(
      "done",
      expect.objectContaining({ incomplete: 1, incompleteTables: "fee_assignments:camp_years_failed+held_year" }),
    );
    // Codes only: no operator-facing line reaches the stored summary.
    const summary = (lease.close.mock.calls.at(-1) as unknown[] | undefined)?.[1];
    expect(JSON.stringify(summary)).not.toContain("were not imported");
  });

  // 22 (#2512): an audit row must not read as 0 inserted when an errored table wrote rows.
  it("records a table that wrote rows before failing, with its inserted rows in the total", async () => {
    vi.mocked(runMigration).mockResolvedValueOnce({
      tables: [
        { targetTable: "profiles", sourceTable: "members", read: 1, inserted: 1, skipped: 0, status: "done" },
        {
          targetTable: "member_tags",
          sourceTable: "tags",
          read: 2,
          inserted: 2,
          skipped: 0,
          status: "error",
          error: "fee_assignments fan-out failed after 2 member_tags row(s) were written: boom",
          writtenBeforeError: true,
        },
      ],
    });
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    await res.text();
    expect(lease.close).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ inserted: 3, partialErrors: 1, partialTables: "member_tags" }),
    );
  });

  it("stores no incomplete fields for a run whose tables all finished", async () => {
    vi.mocked(runMigration).mockResolvedValueOnce({
      tables: [{ targetTable: "profiles", sourceTable: "members", read: 1, inserted: 1, skipped: 0, status: "done" }],
    });
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    await res.text();
    const summary = (lease.close.mock.calls.at(-1) as unknown[] | undefined)?.[1];
    expect(summary).not.toHaveProperty("incomplete");
    expect(summary).not.toHaveProperty("incompleteTables");
  });

  it("releases the run as failed when the runner throws", async () => {
    vi.mocked(runMigration).mockRejectedValueOnce(new Error("boom"));
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    const events = await readEvents(res);
    expect(events.at(-1)).toEqual({ type: "run_failed", error: "boom" });
    expect(lease.close).toHaveBeenCalledWith("failed", { error: "unexpected" });
  });

  // Copilot round fifteen: the panel offers "Record source project" when the run names origin_unrecorded.
  it("names the prerequisite a run failed on, so the panel can offer its recovery", async () => {
    vi.mocked(runMigration).mockRejectedValueOnce(
      new RunPrerequisiteError("origin_unrecorded", "The import's source project was not recorded before it ran."),
    );
    const res = await POST(req({ sessionHandle: "h", plan: PLAN }), ctx);
    const events = await readEvents(res);
    expect(events.at(-1)).toEqual({
      type: "run_failed",
      error: "The import's source project was not recorded before it ran.",
      reason: "origin_unrecorded",
    });
  });

  it("treats an empty `only` array as a full-plan run, not a zero-table run", async () => {
    const res = await POST(req({ sessionHandle: "h", plan: PLAN, only: [] }), ctx);
    await res.text();

    expect(vi.mocked(runMigration)).toHaveBeenCalledWith(
      expect.anything(),
      "org-1",
      expect.anything(),
      expect.objectContaining({ only: undefined }),
    );
  });
});
