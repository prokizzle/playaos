"use server";

import { dbAdmin } from "@playa-os/db/client";
import { importantDates } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { regenerateCalendarFeedToken } from "@playa-os/portal-data/calendar/feed-token";
import { insertImportantDate, lockWritableImportantDate } from "@playa-os/portal-data/settings/important-dates-admin";
import { invalidate } from "@playa-os/portal-infra/cache";
import { NotFoundError, ValidationError } from "@playa-os/portal-infra/errors/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { type RenderableEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

import { dateScopeCondition } from "./dates-scope";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface DateFields {
  title: string;
  description: string;
  date: string;
  endDate: string | null;
  category: string;
  isVisible: boolean;
}

function readDateFields(formData: FormData): DateFields {
  return {
    title: formData.get("title") as string,
    description: formData.get("description") as string,
    date: (formData.get("date") as string | null) ?? "",
    endDate: (formData.get("end_date") as string) || null,
    category: formData.get("category") as string,
    isVisible: formData.has("is_visible_checked"),
  };
}

/**
 * Validate the submitted dates against the scope. An annual row (start and end) must fall in the annual year; an
 * event's dates may predate it (dues or ticket deadlines), so any well-formed date is accepted.
 */
function assertDatesFitScope(scope: RenderableEventScope, { date, endDate }: DateFields): void {
  if (!ISO_DATE_RE.test(date) || (endDate !== null && !ISO_DATE_RE.test(endDate))) {
    throw new ValidationError("Dates must be in YYYY-MM-DD format");
  }
  if (endDate && endDate < date) {
    throw new ValidationError("End date must be on or after the start date");
  }
  if (scope.kind === "annual") {
    const outsideYear = (value: string) => Number(value.slice(0, 4)) !== scope.year;
    if (outsideYear(date) || (endDate !== null && outsideYear(endDate))) {
      throw new ValidationError(`The dates must fall in ${scope.year}`);
    }
  }
}

/**
 * The token is the scope the form was rendered for (ADR-132), re-authorized here rather than
 * re-read from the event cookie. The row's `year` is the scope's year, never the server clock or
 * the submitted date.
 */
export async function createImportantDate(scopeToken: unknown, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireAdminContext();
      // gate: requireAdminContext() above admitted the caller, delegates included.
      const scope = await resolveRenderedEventScope(
        delegatedScopeActor({ orgId, profileId, role }, true),
        scopeToken,
        "manage",
      );

      const fields = readDateFields(formData);
      assertDatesFitScope(scope, fields);

      const notifyDays = formData.get("notify_days") as string;
      const notifyDaysBefore = notifyDays
        ? notifyDays
            .split(",")
            .map((d) => parseInt(d.trim(), 10))
            .filter((n) => !Number.isNaN(n))
        : [];

      // The rendered scope is a pre-check; the insert re-checks the event under its lock.
      await insertImportantDate(orgId, {
        ...fields,
        notifyDaysBefore,
        eventId: scope.kind === "event" ? scope.event.id : null,
        year: scope.year,
      });

      invalidate.settingsDates();
    },
    { action: "createImportantDate" },
  );
}

export async function updateImportantDate(scopeToken: unknown, id: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireAdminContext();
      // gate: requireAdminContext() above admitted the caller, delegates included.
      const scope = await resolveRenderedEventScope(
        delegatedScopeActor({ orgId, profileId, role }, true),
        scopeToken,
        "manage",
      );

      const fields = readDateFields(formData);
      assertDatesFitScope(scope, fields);

      // Only a row of the rendered scope: an id from another event or year is a miss. The row and
      // its event stay locked to commit, so an archive that lands after the scope check still refuses.
      await dbAdmin.transaction(async (tx) => {
        const row = await lockWritableImportantDate(tx, orgId, id, {
          lock: "no key update",
          where: dateScopeCondition(orgId, scope),
          scopeEventId: scope.kind === "event" ? scope.event.id : undefined,
        });
        if (!row) throw new NotFoundError("Important date");
        await tx
          .update(importantDates)
          .set({ ...fields, year: scope.year })
          .where(and(eq(importantDates.id, row.id), eq(importantDates.orgId, orgId)));
      });

      invalidate.settingsDates();
    },
    { action: "updateImportantDate" },
  );
}

export async function deleteImportantDate(scopeToken: unknown, id: string) {
  return withErrorHandling(
    async () => {
      const { orgId, profileId, role } = await requireAdminContext();
      // gate: requireAdminContext() above admitted the caller, delegates included.
      const scope = await resolveRenderedEventScope(
        delegatedScopeActor({ orgId, profileId, role }, true),
        scopeToken,
        "manage",
      );

      await dbAdmin.transaction(async (tx) => {
        const row = await lockWritableImportantDate(tx, orgId, id, {
          lock: "update",
          where: dateScopeCondition(orgId, scope),
          scopeEventId: scope.kind === "event" ? scope.event.id : undefined,
        });
        if (!row) throw new NotFoundError("Important date");
        await tx.delete(importantDates).where(and(eq(importantDates.id, row.id), eq(importantDates.orgId, orgId)));
      });

      invalidate.settingsDates();
    },
    { action: "deleteImportantDate" },
  );
}

export async function regenerateCalendarFeed() {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();
      // Overwrites the token → the previous feed URL immediately stops resolving.
      await regenerateCalendarFeedToken(orgId);
      invalidate.settingsDates();
    },
    { action: "regenerateCalendarFeed" },
  );
}
