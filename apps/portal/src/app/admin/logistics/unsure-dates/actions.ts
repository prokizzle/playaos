"use server";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { listUnsureDateMembers, type UnsureMember } from "@playa-os/portal-data/queries/event-logistics";
import { ForbiddenError, NotFoundError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { resolveRenderedEventScope } from "@/lib/request-event-scope";

/**
 * The logistics pages gate on the operations role. Server actions are POST endpoints callable on
 * their own, so each one re-checks it before any read or write.
 */
async function requireOperationsContext() {
  const { orgId, profileId, role } = await requireAdminContext();
  const hasOperations = await hasAdminRole("operations");
  if (!hasOperations) throw new ForbiddenError("Operations role required.");
  return { orgId, profileId, role, hasOperations };
}

/**
 * Members of the rendered scope (ADR-132) still missing a travel date. The token is the one the page
 * rendered, re-authorized here rather than re-read from the event cookie.
 */
export async function getUnsureDateMembers(scopeToken: unknown) {
  return withErrorHandling<UnsureMember[]>(
    async () => {
      const { orgId, profileId, role, hasOperations } = await requireOperationsContext();
      const scope = await resolveRenderedEventScope(
        delegatedScopeActor({ orgId, profileId, role }, hasOperations),
        scopeToken,
        "manage",
        // Read-only: an archived event's missing travel dates stay listable.
        { access: "read" },
      );
      return listUnsureDateMembers(orgId, scope);
    },
    { action: "getUnsureDateMembers" },
  );
}

/** Travel date nudges are handled by a third-party service. No-op. */
export async function sendDateNudge(userId: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireOperationsContext();
      const member = await dbAdmin.query.profiles.findFirst({
        columns: { id: true },
        where: and(eq(profiles.id, userId), eq(profiles.orgId, orgId)),
      });
      if (!member) throw new NotFoundError("Member");
      // Email sending handled by third-party service.
    },
    { action: "sendDateNudge" },
  );
}

/** Bulk travel date nudges are handled by a third-party service. No-op. */
export async function sendBulkDateNudges(userIds: string[]) {
  return withErrorHandling(
    async () => {
      // V2: role gate FIRST so callers without it can't probe the action with `[]`.
      await requireOperationsContext();
      if (userIds.length === 0) return { sent: 0, failed: 0 };
      // Email sending handled by third-party service.
      return { sent: 0, failed: 0 };
    },
    { action: "sendBulkDateNudges" },
  );
}
