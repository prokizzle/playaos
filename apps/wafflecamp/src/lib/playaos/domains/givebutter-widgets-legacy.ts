// Internal legacy writer, reached only through the camp-settings facade. No "use server":
// that would expose each export as a Server Action that bypasses backend selection.

import { invalidate } from "@/lib/cache";
import {
  assertValidTierKey,
  assertValidWidgetCategory,
  assertValidWidgetId,
  type WidgetCategory,
} from "@/lib/contracts";
import { ActionError } from "@/lib/errors/errors";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import { createClient } from "@/lib/supabase/server";

export async function upsertWidget(formData: FormData) {
  return withErrorHandling(
    async () => {
      await requireAuth();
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
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.settingsGivebutterWidgets();
    },
    { action: "upsertWidget" },
  );
}

export async function deleteWidget(id: string) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase
        .from("givebutter_widgets" as never)
        .delete()
        .eq("id" as never, id as never);

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.settingsGivebutterWidgets();
    },
    { action: "deleteWidget" },
  );
}

export async function toggleWidget(id: string, isActive: boolean) {
  return withErrorHandling(
    async () => {
      await requireAuth();
      const supabase = await createClient();

      const { error } = await supabase
        .from("givebutter_widgets" as never)
        .update({ is_active: isActive, updated_at: new Date().toISOString() } as never)
        .eq("id" as never, id as never);

      if (error) {
        throw new ActionError(error.message, "DATABASE");
      }

      invalidate.settingsGivebutterWidgets();
    },
    { action: "toggleWidget" },
  );
}
