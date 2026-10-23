"use server";
import { invalidate } from "@/lib/cache";
import { assertValidTierKey, assertValidWidgetCategory, assertValidWidgetId } from "@/lib/contracts";
import { withErrorHandling } from "@/lib/errors/handler";
import { requirePlayaosFinance } from "@/lib/playaos/finance-request";
export async function upsertWidget(form: FormData): Promise<void> {
  await withErrorHandling(
    async () => {
      const category = String(form.get("category"));
      const tierKey = String(form.get("tier_key"));
      const widgetId = String(form.get("widget_id")).trim();
      assertValidWidgetCategory(category);
      assertValidTierKey(category, tierKey);
      assertValidWidgetId(widgetId);
      await (await requirePlayaosFinance()).campSettings.widgetOperation({
        action: "upsert",
        category,
        tierKey,
        widgetId,
        label: String(form.get("label") ?? "").trim() || null,
      });
      invalidate.settingsGivebutterWidgets();
    },
    { action: "upsertWidget" },
  );
}
export async function deleteWidget(id: string): Promise<void> {
  await withErrorHandling(
    async () => {
      await (await requirePlayaosFinance()).campSettings.widgetOperation({ action: "delete", id });
      invalidate.settingsGivebutterWidgets();
    },
    { action: "deleteWidget" },
  );
}
export async function toggleWidget(id: string, isActive: boolean): Promise<void> {
  await withErrorHandling(
    async () => {
      await (await requirePlayaosFinance()).campSettings.widgetOperation({ action: "toggle", id, isActive });
      invalidate.settingsGivebutterWidgets();
    },
    { action: "toggleWidget" },
  );
}
