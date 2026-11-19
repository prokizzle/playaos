import type { NextRequest } from "next/server";

import { z } from "zod/v4";

import { createRunnerPorts } from "@/lib/migration-execute";
import { failureSummary, openRun, type RunOutcome, type RunSummary } from "@/lib/migration-lease";
import { migrationPlanSchema, targetTableNameSchema } from "@/lib/migration-plan-schema";
import { RunPrerequisiteError, SourceReadError } from "@/lib/migration-run-errors";
import { type ProgressEvent, type RunResult, runMigration } from "@/lib/migration-runner";
import { openMigrationSession } from "@/lib/migration-session";
import { normalizeSourceUrl, verifyServiceRoleKey } from "@/lib/migration-source";
import { getPlatformUser, requireOrgAccess } from "@/lib/platform-auth";

// The runner reads from the source over the network and writes via `dbAdmin` — Node runtime, never
// cached, streamed as it goes.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Next reads `maxDuration` statically, so it must stay a literal. The budget derives from it: the run
// starts no new table after EXECUTE_BUDGET_MS, finishes the one in progress and releases its lease
// before the platform kills the function (a killed run blocks the org until its lease goes stale).
// The platform limit counts from the request, so the budget does too: auth, the session, the key
// probe and the lease all spend it.
export const maxDuration = 300;
const EXECUTE_BUDGET_MS = (maxDuration - 60) * 1000;
/** Why a run that spent its budget before its first table was refused. */
const PREFLIGHT_BUDGET_EXHAUSTED = "preflight_budget_exhausted";

const bodySchema = z.object({
  sessionHandle: z.string().min(1),
  plan: migrationPlanSchema,
  /** Re-run just these target tables (the "re-run failed tables" path); omit to run the whole plan. */
  only: z.array(targetTableNameSchema).optional(),
});

/** The run's stored summary: counts only, never row payloads or messages. */
function summarizeImport(result: RunResult, aborted: boolean): { status: RunOutcome; summary: RunSummary } {
  const sum = (key: "read" | "inserted" | "skipped") => result.tables.reduce((n, t) => n + t[key], 0);
  const errors = result.tables.filter((t) => t.status === "error").length;
  const remaining = result.remaining?.length ?? 0;
  // A run that finished but left rows for a re-run is still `done`; its row says which tables, by
  // name and reason code only (`table:reason+reason`, comma-separated), so it never reads as clean.
  const incomplete = result.tables.filter((t) => t.status === "incomplete");
  // Error tables whose own rows were written before the error: their counts are in the sums below.
  const partial = result.tables.filter((t) => t.status === "error" && t.writtenBeforeError);
  return {
    status: errors > 0 || aborted ? "failed" : "done",
    summary: {
      ...(remaining > 0 ? { outcome: "budget_exhausted", remaining } : {}),
      ...(incomplete.length > 0
        ? {
            incomplete: incomplete.length,
            incompleteTables: incomplete
              .map((t) => `${t.targetTable}:${(t.incompleteReasons ?? []).join("+")}`)
              .join(","),
          }
        : {}),
      ...(partial.length > 0
        ? { partialErrors: partial.length, partialTables: partial.map((t) => t.targetTable).join(",") }
        : {}),
      tables: result.tables.length,
      errors,
      read: sum("read"),
      inserted: sum("inserted"),
      skipped: sum("skipped"),
      aborted,
    },
  };
}

/** The named prerequisite a run failed on, so the panel can offer its recovery (`origin_unrecorded`). */
function failureReason(err: unknown): string | null {
  return err instanceof RunPrerequisiteError || err instanceof SourceReadError ? err.reason : null;
}

function jsonError(status: number, error: string, reason?: string): Response {
  return new Response(JSON.stringify(reason ? { error, reason } : { error }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

/**
 * Execute step (PLA-838 / 207c): run the FK-ordered migration and stream per-table progress to the
 * client as Server-Sent Events. `orgId` comes from the route (never the body) and is matched against
 * the org sealed into the migration session handle, so a handle can only ever drive the org it was
 * issued for. Each SSE `data:` line is one {@link ProgressEvent}.
 */
export async function POST(request: NextRequest, ctx: { params: Promise<{ orgId: string }> }): Promise<Response> {
  const startedAt = Date.now();
  const outOfTime = (): boolean => Date.now() - startedAt >= EXECUTE_BUDGET_MS;
  const { orgId } = await ctx.params;

  // Non-redirecting auth: this is fetched from the client, so a 401/403 must come back as JSON the
  // panel can read rather than a 302 to /login.
  const user = await getPlatformUser();
  if (!user) return jsonError(401, "You are not signed in.");
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) return jsonError(403, "You don't have access to this organization.");

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError(400, "The request body must be valid JSON.");
  }
  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) return jsonError(400, "The migration request was malformed.");

  const session = await openMigrationSession(parsed.data.sessionHandle);
  if (!session || session.orgId !== orgId) {
    return jsonError(401, "Your migration session has expired. Reconnect the source and try again.");
  }
  // Connect verified the key; re-check it, since an import reads the source as the whole of it.
  const origin = normalizeSourceUrl(session.projectUrl);
  if (!origin) return jsonError(400, "The migration source URL is not a valid Supabase project URL.");
  const role = await verifyServiceRoleKey(origin, session.serviceRoleKey);
  if (!role.ok) return jsonError(403, role.error, role.reason);

  // The org's import lease (playa-0i3qp.11.5.13): one import or finalize per org at a time.
  const run = await openRun(orgId, "import", null, user.id);
  if (!run) return jsonError(409, "An import or finalize is already running for this organization. Try again later.");
  if (outOfTime()) {
    await run.close("failed", { error: PREFLIGHT_BUDGET_EXHAUSTED });
    return jsonError(
      503,
      "The import ran out of time before it could start. Nothing was imported; try again.",
      PREFLIGHT_BUDGET_EXHAUSTED,
    );
  }
  const signal = AbortSignal.any([request.signal, run.signal]);

  let ports: ReturnType<typeof createRunnerPorts>;
  try {
    ports = createRunnerPorts(session, signal, run.fence);
  } catch (err) {
    await run.close("failed", failureSummary(err));
    throw err;
  }
  // An empty `only` array means "run the whole plan", not "run nothing" — a zero-table run would
  // otherwise emit run_started/run_done and satisfy the execute-step gate without importing anything.
  const only = parsed.data.only?.length ? new Set(parsed.data.only) : undefined;
  const { plan } = parsed.data;

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: ProgressEvent): void => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          // The client went away mid-flush; stop emitting (request.signal stops the runner).
          closed = true;
        }
      };

      let outcome: { status: RunOutcome; summary: RunSummary } = { status: "failed", summary: { error: "unknown" } };
      try {
        const result = await runMigration(plan, orgId, ports, { onProgress: send, only, signal, outOfTime });
        outcome = summarizeImport(result, signal.aborted);
      } catch (err) {
        outcome = { status: "failed", summary: failureSummary(err) };
        // A failure outside any single table (the runner catches per-table errors itself) — surface
        // it as a terminal run_failed event so the panel shows a message instead of hanging.
        const message = err instanceof Error ? err.message : "The migration failed unexpectedly.";
        // biome-ignore lint/suspicious/noConsole: platform app has no shared logger yet.
        console.error("[migration][execute] run failed", err);
        const reason = failureReason(err);
        send({ type: "run_failed", error: message, ...(reason ? { reason } : {}) });
      } finally {
        await run.close(outcome.status, outcome.summary);
        // Guard the close: if the client disconnected, the controller may already be closed and
        // close() throws "Controller is already closed", which would surface as an uncaught rejection.
        try {
          if (!closed) controller.close();
        } catch {
          // already closed by the cancelled stream — nothing to do
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
}
