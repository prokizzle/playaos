"use server";

import { and, eq } from "drizzle-orm";

import { requireAdminContext } from "@/lib/auth/clerk";
import { invalidate } from "@/lib/cache";
import { db } from "@/lib/drizzle";
import { importantDates } from "@/lib/drizzle/schema/schema";
import { withErrorHandling } from "@/lib/errors/handler";

export async function createImportantDate(formData: FormData) {
  return withErrorHandling(
    async () => {
      const { orgId } = await requireAdminContext();

      const title = formData.get("title") as string;
      const description = formData.get("description") as string;
      const date = formData.get("date") as string;
      const category = formData.get("category") as string;
      const notifyDays = formData.get("notify_days") as string;
      const year = new Date().getFullYear();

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
        category,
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
      const category = formData.get("category") as string;
      const isVisible = formData.get("is_visible") === "true";

      await db
        .update(importantDates)
        .set({ title, description, date, category, isVisible })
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
