import { dbAdmin } from "@playa-os/db/client";
import { dailyHeadcount, menuItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { getKitchenBriefingSetting } from "@playa-os/portal-data/settings/kitchen-briefing-settings";
import { Card } from "@playaos/ui-kit";
import { and, asc, eq, gte } from "drizzle-orm";
import { ChefHat, Sparkles } from "lucide-react";
import type { Metadata } from "next";

import { getCampSettingsMap } from "@/app/member/dashboard/queries/camp-settings";
import { requireEventFeature } from "@/lib/event-features";

import { currentDateInTz, DEFAULT_CAMP_TZ, resolveTimeZone } from "../../important-dates/important-dates-helpers";
import { updateKitchenBriefingSetting } from "./actions";
import { BriefingGenerator } from "./briefing-generator";
import { KitchenBriefingScheduleForm } from "./schedule-form";

export const metadata: Metadata = {
  title: "Kitchen Briefing | Admin",
  description: "AI-generated kitchen prep briefings",
};

export default async function KitchenBriefingPage() {
  const { orgId, role } = await requireAdminContext();
  await requireEventFeature("KitchenManagement", "admin");
  const year = await getActiveCampYear(orgId);
  const settings = await getCampSettingsMap(orgId);
  const campTz = resolveTimeZone(settings.timezone, DEFAULT_CAMP_TZ);
  const today = currentDateInTz(campTz);

  // Get upcoming dates with menu items
  const menuItemRows = await dbAdmin
    .select({
      date: menuItems.date,
      mealType: menuItems.mealType,
      name: menuItems.name,
      description: menuItems.description,
    })
    .from(menuItems)
    .where(
      and(
        eq(menuItems.year, year),
        eq(menuItems.orgId, orgId),
        eq(menuItems.isActive, true),
        gte(menuItems.date, today),
      ),
    )
    .orderBy(asc(menuItems.date), asc(menuItems.mealType));

  // Get daily headcount data
  const headcountRows = await dbAdmin.select().from(dailyHeadcount).where(eq(dailyHeadcount.orgId, orgId));

  const scheduleSetting = role === "super_admin" ? await getKitchenBriefingSetting(orgId) : null;

  // Group menu items by date
  const menuByDate = menuItemRows.reduce<
    Record<string, { date: string; meal_type: string; name: string; description: string | null }[]>
  >((acc, item) => {
    const mapped = { date: item.date, meal_type: item.mealType, name: item.name, description: item.description };
    const existing = acc[item.date];
    if (existing) {
      existing.push(mapped);
    } else {
      acc[item.date] = [mapped];
    }
    return acc;
  }, {});

  // Get unique dates
  const dates = Object.keys(menuByDate).sort();

  // Map headcounts by date
  type Headcount = {
    date_value: string | null;
    total_present: number | null;
    vegans: number | null;
    vegetarians: number | null;
    gluten_free: number | null;
    dairy_free: number | null;
    nut_allergies: number | null;
  };
  const headcountByDate = headcountRows.reduce<Record<string, Headcount>>((acc, h) => {
    if (h.dateValue) {
      acc[h.dateValue] = {
        date_value: h.dateValue,
        total_present: h.totalPresent,
        vegans: h.vegans,
        vegetarians: h.vegetarians,
        gluten_free: h.glutenFree,
        dairy_free: h.dairyFree,
        nut_allergies: h.nutAllergies,
      };
    }
    return acc;
  }, {});

  return (
    <div className="space-y-8">
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <ChefHat className="h-6 w-6" />
          Kitchen Prep Briefing
          <Sparkles className="h-5 w-5 text-warning" />
        </h1>
        <p className="mt-1 text-base-content/60">AI-generated daily briefings for the kitchen lead</p>
      </div>

      {scheduleSetting && (
        <Card title="Scheduled daily email">
          <p className="mb-4 text-base-content/60 text-sm">
            Opt-in for this camp. The ADR-089 kitchen-briefing job ships unarmed — enabling here only takes effect after
            camp ops schedules it. When running, it emails a prep briefing for the camp-local date once per day (skipped
            when there is no menu).
          </p>
          <KitchenBriefingScheduleForm
            enabled={scheduleSetting.enabled}
            recipientEmail={scheduleSetting.recipientEmail}
            actions={{ updateSetting: updateKitchenBriefingSetting }}
          />
        </Card>
      )}

      <Card title="Generate Briefing">
        <p className="text-base-content/60 text-sm">Select a date to generate an AI-powered kitchen prep briefing</p>
        <BriefingGenerator
          dates={dates}
          menuByDate={
            menuByDate as Record<
              string,
              { date: string; meal_type: string; name: string; description: string | null }[]
            >
          }
          headcountByDate={headcountByDate}
        />
      </Card>
    </div>
  );
}
