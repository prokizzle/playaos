import { dbAdmin } from "@playa-os/db/client";
import { importantDates } from "@playa-os/db/schema";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";

import { getActiveYear } from "../queries/active-year";
import { SettingsError } from "./admin";
export const dateInputSchema = z
  .object({
    title: z.string().trim().min(1),
    description: z.string(),
    date: z.string().date(),
    endDate: z.string().date().nullable(),
    category: z.enum(["dues", "documents", "tickets", "event", "other", "system"]),
    notifyDaysBefore: z.array(z.number().int().nonnegative()),
  })
  .strict()
  .refine((value) => !value.endDate || value.endDate >= value.date, {
    message: "End date must not precede start date",
  });
export const dateOperationSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), input: dateInputSchema }).strict(),
  z.object({ action: z.literal("update"), id: z.string().uuid(), input: dateInputSchema }).strict(),
  z.object({ action: z.literal("delete"), id: z.string().uuid() }).strict(),
]);
export async function listAdminImportantDates(orgId: string) {
  const active = await getActiveYear(orgId);
  if (!active) throw new SettingsError("conflict", "No active camp year");
  return dbAdmin
    .select({
      id: importantDates.id,
      title: importantDates.title,
      description: importantDates.description,
      date: importantDates.date,
      endDate: importantDates.endDate,
      category: importantDates.category,
      notifyDaysBefore: importantDates.notifyDaysBefore,
      isSystem: importantDates.isSystem,
      slug: importantDates.slug,
    })
    .from(importantDates)
    .where(and(eq(importantDates.orgId, orgId), eq(importantDates.year, active.year)))
    .orderBy(asc(importantDates.date));
}
export async function updateAdminImportantDates(orgId: string, operation: z.infer<typeof dateOperationSchema>) {
  if (operation.action === "create") {
    await dbAdmin
      .insert(importantDates)
      .values({ ...operation.input, orgId, year: Number(operation.input.date.slice(0, 4)), isSystem: false });
    return { success: true as const };
  }
  await dbAdmin.transaction(async (tx) => {
    const row = await tx.query.importantDates.findFirst({
      where: and(eq(importantDates.orgId, orgId), eq(importantDates.id, operation.id)),
    });
    if (!row) throw new SettingsError("not_found", "Important date not found");
    if (operation.action === "delete") {
      if (row.isSystem) throw new SettingsError("conflict", "System dates cannot be deleted");
      await tx.delete(importantDates).where(and(eq(importantDates.orgId, orgId), eq(importantDates.id, row.id)));
    } else {
      await tx
        .update(importantDates)
        .set({
          ...operation.input,
          year: Number(operation.input.date.slice(0, 4)),
          updatedAt: new Date().toISOString(),
        })
        .where(and(eq(importantDates.orgId, orgId), eq(importantDates.id, row.id)));
    }
  });
  return { success: true as const };
}
