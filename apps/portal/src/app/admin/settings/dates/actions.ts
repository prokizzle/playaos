"use server";

import { dbAdmin } from "@playa-os/db/client";
import { importantDates } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { regenerateCalendarFeedToken } from "@playa-os/portal-data/calendar/feed-token";
import { invalidate } from "@playa-os/portal-infra/cache";
import { ValidationError } from "@playa-os/portal-infra/errors";
import { withErrorHandling } from "@playa-os/portal-infra/errors/handler";
import { and, eq } from "drizzle-orm";

export async function createImportantDate(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const title = formData.get("title") as string;
      const description = formData.get("description") as string;
      const date = formData.get("date") as string;
      const endDate = (formData.get("end_date") as string) || null;
      const category = formData.get("category") as string;
      const isVisible = formData.has("is_visible_checked");
      const notifyDays = formData.get("notify_days") as string;
      // Derive the camp year from the submitted date, not the server clock —
      // the two diverge around a camp-year boundary (AGENTS.md anti-pattern).
      const year = Number(date.slice(0, 4));

      if (endDate && endDate < date) {
        throw new ValidationError("End date must be on or after the start date");
      }

      const notifyDaysBefore = notifyDays
        ? notifyDays
            .split(",")
            .map((d) => parseInt(d.trim(), 10))
            .filter((n) => !Number.isNaN(n))
        : [];

      await dbAdmin.insert(importantDates).values({
        title,
        description,
        date,
        endDate,
        category,
        isVisible,
        notifyDaysBefore: notifyDaysBefore,
        year,
        orgId,
      });

      invalidate.settingsDates();
    },
    { action: "createImportantDate" },
  );
}

export async function updateImportantDate(id: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const title = formData.get("title") as string;
      const description = formData.get("description") as string;
      const date = formData.get("date") as string;
      const endDate = (formData.get("end_date") as string) || null;
      const category = formData.get("category") as string;
      const isVisible = formData.has("is_visible_checked");

      if (endDate && endDate < date) {
        throw new ValidationError("End date must be on or after the start date");
      }

      await dbAdmin
        .update(importantDates)
        .set({
          title,
          description,
          date,
          endDate,
          category,
          isVisible,
          // Keep `year` consistent with `date`: editing a date into another camp
          // year must move the row with it (the create path derives it too).
          year: Number(date.slice(0, 4)),
        })
        .where(and(eq(importantDates.id, id), eq(importantDates.orgId, orgId)));

      invalidate.settingsDates();
    },
    { action: "updateImportantDate" },
  );
}

export async function deleteImportantDate(id: string) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      await dbAdmin.delete(importantDates).where(and(eq(importantDates.id, id), eq(importantDates.orgId, orgId)));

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
