import type { NextRequest } from "next/server";

import { z } from "zod/v4";

import { createRunnerPorts } from "@/lib/migration-execute";
import { migrationPlanSchema, targetTableNameSchema } from "@/lib/migration-plan-schema";
import { type ProgressEvent, runMigration } from "@/lib/migration-runner";
import { openMigrationSession } from "@/lib/migration-session";
import { getPlatformUser, requireOrgAccess } from "@/lib/platform-auth";

// The runner reads from the source over the network and writes via `dbAdmin` — Node runtime, never
// cached, streamed as it goes.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  sessionHandle: z.string().min(1),
  plan: migrationPlanSchema,
  /** Re-run just these target tables (the "re-run failed tables" path); omit to run the whole plan. */
  only: z.array(targetTableNameSchema).optional(),
});

function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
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

  const ports = createRunnerPorts(session, request.signal);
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

      try {
        await runMigration(plan, orgId, ports, { onProgress: send, only, signal: request.signal });
      } catch (err) {
        // A failure outside any single table (the runner catches per-table errors itself) — surface
        // it as a terminal run_failed event so the panel shows a message instead of hanging.
        const message = err instanceof Error ? err.message : "The migration failed unexpectedly.";
        // biome-ignore lint/suspicious/noConsole: platform app has no shared logger yet.
        console.error("[migration][execute] run failed", err);
        send({ type: "run_failed", error: message });
      } finally {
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
