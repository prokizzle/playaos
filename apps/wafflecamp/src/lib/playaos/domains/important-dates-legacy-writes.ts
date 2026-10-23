"use server";

import { z } from "zod";

import { invalidate } from "@/lib/cache";
import { ValidationError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth, unwrapMutation } from "@/lib/errors/helpers";
import { assertLegacyBackend } from "@/lib/playaos/legacy-only";
import { createServiceClient } from "@/lib/supabase/server";

const importantDateSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().default(""),
  date: z.string().min(1, "Date is required"),
  end_date: z.string().optional().default(""),
  category: z.string().min(1, "Category is required"),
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

export async function createImportantDate(formData: FormData) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Legacy important-dates writes");
      await requireAuth();
      const supabase = createServiceClient();
      const { title, description, date, endDate, category, notifyDaysBefore } = parseFormData(formData);
      const year = new Date().getFullYear();

      unwrapMutation(
        await supabase.from("important_dates").insert({
          title,
          description,
          date,
          end_date: endDate,
          category,
          notify_days_before: notifyDaysBefore,
          year,
        }),
      );

      invalidate.settingsDates();
    },
    { action: "createImportantDate" },
  );
}

export async function updateImportantDate(id: string, formData: FormData) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Legacy important-dates writes");
      await requireAuth();
      const supabase = createServiceClient();
      const { title, description, date, endDate, category, notifyDaysBefore } = parseFormData(formData);

      unwrapMutation(
        await supabase
          .from("important_dates")
          .update({
            title,
            description,
            date,
            end_date: endDate,
            category,
            notify_days_before: notifyDaysBefore,
          })
          .eq("id", id),
      );

      invalidate.settingsDates();
    },
    { action: "updateImportantDate", extra: { id } },
  );
}

export async function deleteImportantDate(id: string) {
  return withErrorHandling(
    async () => {
      assertLegacyBackend("Legacy important-dates writes");
      await requireAuth();
      const supabase = createServiceClient();

      const { data: row } = await supabase.from("important_dates").select("is_system").eq("id", id).single();
      if (row?.is_system) {
        throw new ValidationError("System dates cannot be deleted");
      }

      unwrapMutation(await supabase.from("important_dates").delete().eq("id", id));

      invalidate.settingsDates();
    },
    { action: "deleteImportantDate", extra: { id } },
  );
}
