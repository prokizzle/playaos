"use server";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { z } from "zod/v4";

import { type ClearOutcome, clearStuckRun, listRuns, type RunHistoryRow } from "@/lib/migration-runs";
import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

/** The runs, and the server's clock when it read them (`isStuckAt`). */
export type ListRunsResult = { ok: true; runs: RunHistoryRow[]; now: string } | { ok: false; error: string };
export type ClearRunResult = { ok: true; outcome: ClearOutcome } | { ok: false; error: string };

const clearSchema = z.object({ runId: z.uuid() });

const NO_ACCESS = "You don't have access to this organization.";

/** Org > Import run history: platform admins of the org only. */
export async function listImportRuns(orgId: string): Promise<ListRunsResult> {
  const user = await requirePlatformUser();
  if (!(await requireOrgAccess(orgId, user.id))) return { ok: false, error: NO_ACCESS };
  try {
    return { ok: true, ...(await listRuns(orgId)) };
  } catch (err) {
    logError(err, { action: "migrationRuns.list", extra: { orgId } });
    return { ok: false, error: "The run history could not be loaded. Try again." };
  }
}

/** "Clear stuck import": expire one stuck run, recording the platform user who cleared it. */
export async function clearStuckImport(orgId: string, input: { runId: string }): Promise<ClearRunResult> {
  const parsed = clearSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "The request was malformed." };
  const user = await requirePlatformUser();
  if (!(await requireOrgAccess(orgId, user.id))) return { ok: false, error: NO_ACCESS };
  try {
    return { ok: true, outcome: await clearStuckRun(orgId, parsed.data.runId, user.id) };
  } catch (err) {
    logError(err, { action: "migrationRuns.clear", extra: { orgId, runId: parsed.data.runId } });
    return { ok: false, error: "The run could not be cleared. Nothing was changed; try again." };
  }
}
