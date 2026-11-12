"use server";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { z } from "zod/v4";

import { type RecordOriginOutcome, recordOrgOrigin } from "@/lib/migration-origin";
import { openMigrationSession } from "@/lib/migration-session";
import { normalizeSourceUrl, verifyServiceRoleKey } from "@/lib/migration-source";
import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

export type RecordOriginResult = RecordOriginOutcome | { ok: false; outcome: "error"; error: string };

const schema = z.object({ sessionHandle: z.string().min(1) });

/**
 * "Record source project": bind the org to the project its migration session connects, when it has
 * imported rows and no recorded origin. Platform admins of the org only; the connected key must be a
 * service-role key, so the operator holds the project being recorded.
 */
export async function recordOrgOriginAction(
  orgId: string,
  input: { sessionHandle: string },
): Promise<RecordOriginResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, outcome: "error", error: "The request was malformed." };
  const user = await requirePlatformUser();
  if (!(await requireOrgAccess(orgId, user.id))) {
    return { ok: false, outcome: "error", error: "You don't have access to this organization." };
  }
  const session = await openMigrationSession(parsed.data.sessionHandle);
  if (!session || session.orgId !== orgId) {
    return {
      ok: false,
      outcome: "error",
      error: "Your migration session has expired. Reconnect the source and try again.",
    };
  }
  const origin = normalizeSourceUrl(session.projectUrl);
  if (!origin) {
    return { ok: false, outcome: "error", error: "The migration source URL is not a valid Supabase project URL." };
  }
  const role = await verifyServiceRoleKey(origin, session.serviceRoleKey);
  if (!role.ok) return { ok: false, outcome: "error", error: role.error };
  try {
    return await recordOrgOrigin(orgId, origin, user.id);
  } catch (err) {
    logError(err, { action: "migrationOrigin.recordAction", extra: { orgId } });
    return {
      ok: false,
      outcome: "error",
      error: "The source project could not be recorded. Nothing was changed; try again.",
    };
  }
}
