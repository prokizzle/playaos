"use server";

import { and, eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { importantDates } from "@/lib/drizzle/schema/schema";
import { ValidationError } from "@/lib/errors";
import { withErrorHandling } from "@/lib/errors/handler";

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
      const year = new Date().getFullYear();

      if (endDate && endDate < date) {
        throw new ValidationError("End date must be on or after the start date");
      }

      const notifyDaysBefore = notifyDays
        ? notifyDays
            .split(",")
            .map((d) => parseInt(d.trim(), 10))
            .filter((n) => !Number.isNaN(n))
        : [];

      await db.insert(importantDates).values({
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

      await db
        .update(importantDates)
        .set({ title, description, date, endDate, category, isVisible })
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

      await db.delete(importantDates).where(and(eq(importantDates.id, id), eq(importantDates.orgId, orgId)));

      invalidate.settingsDates();
    },
    { action: "deleteImportantDate" },
  );
}
