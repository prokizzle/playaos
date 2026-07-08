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

vi.mock("@/lib/migration-runner", () => ({
  runMigration: vi.fn(async (_plan: MappingPlan, _orgId: string, _ports: unknown, opts: RunMigrationOptions) => {
    opts.onProgress?.({ type: "run_started", tables: [{ targetTable: "profiles", sourceTable: "members" }] });
    opts.onProgress?.({
      type: "table_done",
      result: { targetTable: "profiles", sourceTable: "members", read: 1, inserted: 1, skipped: 0, status: "done" },
    });
    opts.onProgress?.({ type: "run_done", result: { tables: [] } });
  }),
}));

import { createRunnerPorts } from "@/lib/migration-execute";
import { runMigration } from "@/lib/migration-runner";
import { openMigrationSession } from "@/lib/migration-session";
import { getPlatformUser, requireOrgAccess } from "@/lib/platform-auth";

import { POST } from "./route";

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
    );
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
