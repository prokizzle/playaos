"use server";

import { invalidate } from "@/lib/cache";
import { requireAuth, unwrapMutation } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

export async function createImportantDate(formData: FormData): Promise<void> {
  await requireAuth();
  const supabase = createServiceClient();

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

  unwrapMutation(
    await supabase.from("important_dates").insert({
      title,
      description,
      date,
      category,
      notify_days_before: notifyDaysBefore,
      year,
    }),
  );

  invalidate.settingsDates();
}

export async function updateImportantDate(id: string, formData: FormData): Promise<void> {
  await requireAuth();
  const supabase = createServiceClient();

  const title = formData.get("title") as string;
  const description = formData.get("description") as string;
  const date = formData.get("date") as string;
  const category = formData.get("category") as string;
  const isVisible = formData.get("is_visible") === "true";

  unwrapMutation(
    await supabase
      .from("important_dates")
      .update({ title, description, date, category, is_visible: isVisible })
      .eq("id", id),
  );

  invalidate.settingsDates();
}

export async function deleteImportantDate(id: string): Promise<void> {
  await requireAuth();
  const supabase = createServiceClient();

  unwrapMutation(await supabase.from("important_dates").delete().eq("id", id));

  invalidate.settingsDates();
}
