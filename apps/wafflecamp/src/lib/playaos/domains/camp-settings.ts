import type { AdminCampSettings, CampSettingsOperation, PlayaOSClient } from "@playaos/api-client";

import { getReminderSettings } from "@/lib/settings/reminder-settings";
import { parseShelterSlotLimitsJson } from "@/lib/settings/shelter-slot-limits";
import { createServiceClient } from "@/lib/supabase/server";

import { type PlayaosBackend, resolveBackend } from "../flag";
export interface CampSettingsDomain {
  catalog: PlayaOSClient["campSettings"]["catalog"];
  catalogOperation: PlayaOSClient["campSettings"]["catalogOperation"];
  widgets: PlayaOSClient["campSettings"]["widgets"];
  widgetOperation: PlayaOSClient["campSettings"]["widgetOperation"];
  admin(): Promise<AdminCampSettings>;
  update(input: CampSettingsOperation): Promise<{ success: true }>;
}
export function buildCampSettingsDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("campSettings"),
): CampSettingsDomain {
  if (backend === "playaos")
    return {
      catalog: () => getClient().campSettings.catalog(),
      catalogOperation: (input) => getClient().campSettings.catalogOperation(input),
      admin: () => getClient().campSettings.admin(),
      update: (input) => getClient().campSettings.update(input),
      widgets: () => getClient().campSettings.widgets(),
      widgetOperation: (input) => getClient().campSettings.widgetOperation(input),
    };
  return {
    async catalog() {
      const db = createServiceClient();
      const [campaigns, items, active] = await Promise.all([
        db.from("givebutter_campaigns").select("id,title,status,last_synced_at").order("title"),
        db.from("givebutter_campaign_items").select("id,campaign_id,name,price,active").order("name"),
        db.from("givebutter_active_tier").select("tier,campaign_id,item_id").eq("tier", "base_dues").maybeSingle(),
      ]);
      for (const row of [campaigns, items, active]) if (row.error) throw row.error;
      return {
        campaigns: (campaigns.data ?? []).map((row) => ({
          id: row.id,
          title: row.title,
          status: row.status,
          lastSyncedAt: row.last_synced_at,
        })),
        items: (items.data ?? []).map((row) => ({
          id: row.id,
          campaignId: row.campaign_id,
          name: row.name,
          price: row.price,
          active: row.active,
        })),
        activeTier: active.data
          ? { tier: "base_dues", campaignId: active.data.campaign_id, itemId: active.data.item_id }
          : null,
      };
    },
    async catalogOperation(input) {
      const legacy = await import("./givebutter-catalog-legacy");
      if (input.action === "sync") {
        const result = await legacy.runCatalogSync();
        if (!result.success) throw new Error(result.error);
        return result.data;
      }
      const result = await legacy.setActiveTier(input);
      if (!result.success) throw new Error(result.error);
      return { success: true };
    },
    async widgets() {
      const supabase = createServiceClient();
      const year = new Date().getFullYear();
      const { data, error } = await supabase
        .from("givebutter_widgets")
        .select("id,category,tier_key,widget_id,label,is_active,year")
        .eq("year", year)
        .order("category")
        .order("tier_key");
      if (error) throw error;
      return {
        year,
        // This legacy adapter reads the annual (year-keyed) tables only (ADR-132).
        eventId: null,
        widgets: (data ?? []).map((row) => ({
          id: row.id,
          category: row.category,
          tierKey: row.tier_key,
          widgetId: row.widget_id,
          label: row.label,
          isActive: row.is_active,
          year: row.year,
        })),
      };
    },
    async widgetOperation(input) {
      const legacy = await import("./givebutter-widgets-legacy");
      let result: Awaited<ReturnType<typeof legacy.deleteWidget>>;
      if (input.action === "delete") result = await legacy.deleteWidget(input.id);
      else if (input.action === "toggle") result = await legacy.toggleWidget(input.id, input.isActive);
      else {
        const form = new FormData();
        form.set("category", input.category);
        form.set("tier_key", input.tierKey);
        form.set("widget_id", input.widgetId);
        form.set("label", input.label ?? "");
        result = await legacy.upsertWidget(form);
      }
      if (!result.success) throw new Error(result.error);
      return { success: true };
    },
    async admin() {
      const supabase = createServiceClient();
      const year = new Date().getFullYear();
      const [limits, fees, enabled, config] = await Promise.all([
        supabase.from("camp_settings").select("value").eq("key", "shelter_slot_limits_by_type").maybeSingle(),
        supabase
          .from("fee_tiers")
          .select("id,name,display_name,amount")
          .eq("year", year)
          .eq("is_active", true)
          .in("name", ["rv_30amp", "rv_50amp"])
          .order("amount"),
        getReminderSettings(),
        supabase
          .from("app_config")
          .select("camp_name,legal_entity,logo_path,address_lines,contract_footer_text")
          .eq("id", "default")
          .maybeSingle(),
      ]);
      for (const result of [limits, fees, config]) if (result.error) throw result.error;
      return {
        year,
        eventId: null,
        slotLimits: parseShelterSlotLimitsJson(limits.data?.value),
        feeTiers: (fees.data ?? []).map((row) => ({
          id: row.id,
          name: row.name,
          displayName: row.display_name,
          amount: String(row.amount),
        })),
        reminders: [
          "payment",
          "onboarding",
          "documents",
          "logistics_undecided",
          "photo_avatar",
          "photo_fullsize",
          "attendance_nudge",
        ].map((type) => ({
          type,
          enabled: [...enabled].includes(type as import("@/lib/settings/reminder-settings").ReminderType),
        })),
        contract: {
          campName: config.data?.camp_name ?? "Camp",
          legalEntity: config.data?.legal_entity ?? "Camp",
          logoUrl: config.data?.logo_path ?? null,
          addressLines: config.data?.address_lines ?? [],
          footerText: config.data?.contract_footer_text ?? null,
        },
      };
    },
    async update(input) {
      if (input.action === "fee_tier") {
        const legacy = await import("./camp-settings-legacy-fees");
        const form = new FormData();
        form.set("display_name", input.displayName);
        form.set("amount", String(input.amount));
        const result = await legacy.updateFeeTier(input.id, form);
        if (!result.success) throw new Error(result.error);
      } else if (input.action === "slot_limits") {
        const result = await (await import("./camp-settings-legacy-logistics")).saveShelterSlotLimits(input.limits);
        if (!result.success) throw new Error(result.error);
      } else if (input.action === "reminder") {
        const result = await (await import("./camp-settings-legacy-cron")).updateReminderSetting(
          input.type,
          input.enabled,
        );
        if (!result.success) throw new Error(result.error);
      } else {
        const result = await (await import("./camp-settings-legacy-contracts")).updateContractSettings({
          ...input,
          logoPath: input.logoUrl,
        });
        if (!result.success) throw new Error(result.error);
      }
      return { success: true };
    },
  };
}
