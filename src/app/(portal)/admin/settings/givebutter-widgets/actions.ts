"use server";

import { invalidate } from "@/lib/cache";
import {
  assertValidTierKey,
  assertValidWidgetCategory,
  assertValidWidgetId,
  type WidgetCategory,
} from "@/lib/contracts";
import { logError } from "@/lib/errors/logger";
import { createClient } from "@/lib/supabase/server";

export async function upsertWidget(formData: FormData): Promise<void> {
  const supabase = await createClient();

  const category = formData.get("category") as string;
  const tierKey = formData.get("tier_key") as string;
  const widgetId = (formData.get("widget_id") as string).trim();
  const label = (formData.get("label") as string)?.trim() || null;
  const year = new Date().getFullYear();

  // Contract enforcement
  assertValidWidgetCategory(category);
  assertValidTierKey(category as WidgetCategory, tierKey);
  assertValidWidgetId(widgetId);

  const { error } = await supabase.from("givebutter_widgets" as never).upsert(
    {
      category,
      tier_key: tierKey,
      widget_id: widgetId,
      label,
      year,
      is_active: true,
      updated_at: new Date().toISOString(),
    } as never,
    { onConflict: "category,tier_key,year" },
  );

  if (error) {
    logError(error, { action: "givebutter-widgets" });
    return;
  }

  invalidate.settingsGivebutterWidgets();
}

export async function deleteWidget(id: string): Promise<void> {
  const supabase = await createClient();

  const { error } = await supabase
    .from("givebutter_widgets" as never)
    .delete()
    .eq("id" as never, id as never);

  if (error) {
    logError(error, { action: "givebutter-widgets" });
    return;
  }

  invalidate.settingsGivebutterWidgets();
}

export async function toggleWidget(id: string, isActive: boolean): Promise<void> {
  const supabase = await createClient();

  const { error } = await supabase
    .from("givebutter_widgets" as never)
    .update({ is_active: isActive, updated_at: new Date().toISOString() } as never)
    .eq("id" as never, id as never);

  if (error) {
    logError(error, { action: "givebutter-widgets" });
    return;
  }

  invalidate.settingsGivebutterWidgets();
}
