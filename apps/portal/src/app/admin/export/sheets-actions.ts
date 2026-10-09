"use server";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { SheetdbError, SheetdbNotEnabledError } from "@playa-os/portal-data/sheetdb/errors";
import { type SheetdbSyncResult, syncGoogleSheets } from "@playa-os/portal-data/sheetdb/service";
import { ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import type { Result } from "@playa-os/portal-infra/errors/result";

export async function syncAllGoogleSheets(): Promise<Result<SheetdbSyncResult>> {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      try {
        return await syncGoogleSheets(orgId);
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
