"use server";

import { z } from "zod";

import { invalidate } from "@/lib/cache";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requirePlayaosAdmin } from "@/lib/playaos/request";

const importantDateSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().default(""),
  date: z.string().min(1, "Date is required"),
  end_date: z.string().optional().default(""),
  category: z.enum(["dues", "documents", "tickets", "event", "other", "system"]),
  notify_days: z.string().default(""),
});

function parseFormData(formData: FormData) {
  const raw = {
    title: formData.get("title") ?? "",
    description: formData.get("description") ?? "",
    date: formData.get("date") ?? "",
    end_date: formData.get("end_date") ?? "",
    category: formData.get("category") ?? "",
    notify_days: formData.get("notify_days") ?? "",
  };

  const parsed = importantDateSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors = Object.fromEntries(
      Object.entries(parsed.error.flatten().fieldErrors).map(([k, v]) => [k, v?.[0] ?? "Invalid"]),
    );
    throw new ValidationError("Invalid date fields", fieldErrors);
  }

  const { title, description, date, end_date, category, notify_days } = parsed.data;
  const notifyDaysBefore = notify_days
    ? notify_days
        .split(",")
        .map((d) => parseInt(d.trim(), 10))
        .filter((n) => !Number.isNaN(n))
    : [];

  return { title, description, date, endDate: end_date || null, category, notifyDaysBefore };
}

export async function createImportantDate(formData: FormData): Promise<void> {
  await withErrorHandling(
    async () => {
      await (await requirePlayaosAdmin()).importantDates.adminOperation({
        action: "create",
        input: parseFormData(formData),
      });
      invalidate.settingsDates();
    },
    { action: "createImportantDate" },
  );
}
export async function updateImportantDate(id: string, formData: FormData): Promise<void> {
  await withErrorHandling(
    async () => {
      await (await requirePlayaosAdmin()).importantDates.adminOperation({
        action: "update",
        id,
        input: parseFormData(formData),
      });
      invalidate.settingsDates();
    },
    { action: "updateImportantDate" },
  );
}
export async function deleteImportantDate(id: string): Promise<void> {
  await withErrorHandling(
    async () => {
      await (await requirePlayaosAdmin()).importantDates.adminOperation({ action: "delete", id });
      invalidate.settingsDates();
    },
    { action: "deleteImportantDate" },
  );
}
