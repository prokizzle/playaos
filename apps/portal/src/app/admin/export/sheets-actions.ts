"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { SheetdbError, SheetdbNotEnabledError } from "@playa-os/portal-data/sheetdb/errors";
import { type SheetdbSyncResult, type SheetdbSyncScope, syncGoogleSheets } from "@playa-os/portal-data/sheetdb/service";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";

import { resolveAdminReadScope } from "@/lib/admin-rendered-scope";
import type { RenderableEventScope } from "@/lib/request-event-scope";

/** The sheet export scope of a rendered scope: the selected event, or the camp year (ADR-132). */
function toSyncScope(scope: RenderableEventScope): SheetdbSyncScope {
  return scope.kind === "event" ? { year: scope.year, eventId: scope.event.id } : { year: scope.year };
}

/**
 * Sync the seven tabs for the scope the export page rendered (playa-0i3qp.11.2.56): the token is
 * re-authorized, never replaced by the active camp year, so a second event in the year never
 * reaches the sheet.
 */
export async function syncAllGoogleSheets(scopeToken: string): Promise<Result<SheetdbSyncResult>> {
  return withErrorHandling(
    async () => {
      const caller = await requireAdminContext();
      const scope = await resolveAdminReadScope(caller, scopeToken);
      try {
        return await syncGoogleSheets(caller.orgId, toSyncScope(scope));
      } catch (error) {
        // SheetDB errors contain sanitized, actionable tab repair instructions.
        if (error instanceof SheetdbError || error instanceof SheetdbNotEnabledError) {
          throw new ValidationError(error.message);
        }
        throw error;
      }
    },
    { action: "syncAllGoogleSheets" },
  );
}
