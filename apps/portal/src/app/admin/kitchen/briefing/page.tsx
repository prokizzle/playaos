import { redirect } from "next/navigation";

import { dbAdmin } from "@playa-os/db/client";
import { menuItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { campLocalDate, resolveTimeZone as resolveEventTimeZone } from "@playa-os/portal-data/email/event-windows";
import { getKitchenBriefingSetting } from "@playa-os/portal-data/settings/kitchen-briefing-settings";
import { Card } from "@playaos/ui-kit";
import { and, asc, eq, gte } from "drizzle-orm";
import { ChefHat, Sparkles } from "lucide-react";
import type { Metadata } from "next";

import { getCampSettingsMap } from "@/app/member/dashboard/queries/camp-settings";
import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { requireEventFeatureInScope } from "@/lib/event-features";
import { eventScopeToken, getRequestEventScope, type RenderableEventScope } from "@/lib/request-event-scope";

import { currentDateInTz, DEFAULT_CAMP_TZ, resolveTimeZone } from "../../important-dates/important-dates-helpers";
import { kitchenRowScope, kitchenScopeLabel, loadKitchenHeadcounts } from "../kitchen-read-scope";
import { updateKitchenBriefingSetting } from "./actions";
import { BriefingGenerator } from "./briefing-generator";
import { KitchenBriefingScheduleForm } from "./schedule-form";

export const metadata: Metadata = {
  title: "Kitchen Briefing | Admin",
  description: "AI-generated kitchen prep briefings",
};

/**
 * The scope's local "today". An event uses its own timezone, falling back the way the scheduled
 * briefing email does (runEventKitchenBriefing) when a draft event has none. The annual path keeps
 * the camp's configured timezone, clamped into the scope year so a past or future year still lists
 * its own dates: another year starts from its January 1, so a past year is shown whole instead of empty.
 */
async function scopeToday(orgId: string, scope: RenderableEventScope): Promise<string> {
  if (scope.kind === "event") return campLocalDate(resolveEventTimeZone(scope.event.timezone));
  const settings = await getCampSettingsMap(orgId);
  const today = currentDateInTz(resolveTimeZone(settings.timezone, DEFAULT_CAMP_TZ));
  return Number(today.slice(0, 4)) === scope.year ? today : `${scope.year}-01-01`;
}

function BriefingHeader({ scopeLabel }: { scopeLabel?: string }) {
  return (
    <div>
      <h1 className="flex items-center gap-2 font-bold text-2xl">
        <ChefHat className="h-6 w-6" />
        Kitchen Prep Briefing
        <Sparkles className="h-5 w-5 text-warning" />
      </h1>
      <p className="mt-1 text-base-content/60">
        {scopeLabel
          ? `AI-generated daily briefings for the kitchen lead — ${scopeLabel}`
          : "AI-generated daily briefings for the kitchen lead"}
      </p>
    </div>
  );
}

export default async function KitchenBriefingPage() {
  const { orgId, profileId, role } = await requireAdminContext();
  const hasOperations = await hasAdminRole("operations");
  if (!hasOperations) redirect("/admin");

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // gate: requireAdminContext() + hasAdminRole("operations") above admitted the caller, operations delegates included.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  await requireEventFeatureInScope("KitchenManagement", orgId, scope.kind === "event" ? scope.event.id : null);
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-8">
        <BriefingHeader />
        <AdminScopeUnavailable scope={scope} action="/admin/kitchen/briefing" feature="kitchen briefings" />
      </div>
    );
  }

  const today = await scopeToday(orgId, scope);

  // Upcoming dates with menu items, for this scope only
  const [menuItemRows, headcountRows] = await Promise.all([
    dbAdmin
      .select({
        date: menuItems.date,
        mealType: menuItems.mealType,
        name: menuItems.name,
        description: menuItems.description,
      })
      .from(menuItems)
      .where(
        and(
          eq(menuItems.orgId, orgId),
          eq(menuItems.isActive, true),
          kitchenRowScope(menuItems, scope),
          gte(menuItems.date, today),
        ),
      )
      .orderBy(asc(menuItems.date), asc(menuItems.mealType)),
    loadKitchenHeadcounts(orgId, scope),
  ]);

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
      <BriefingHeader scopeLabel={kitchenScopeLabel(scope)} />

      {scheduleSetting && (
        <Card title="Scheduled daily email">
          <p className="mb-4 text-base-content/60 text-sm">
            Opt-in for this camp, and applies to every event. The ADR-089 kitchen-briefing job ships unarmed — enabling
            here only takes effect after camp ops schedules it. When running, it emails each event&apos;s prep briefing
            for that event&apos;s local date once per day (skipped when there is no menu).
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
          key={eventScopeToken(scope)}
          dates={dates}
          menuByDate={
            menuByDate as Record<
              string,
              { date: string; meal_type: string; name: string; description: string | null }[]
            >
          }
          headcountByDate={headcountByDate}
          scopeToken={eventScopeToken(scope)}
        />
      </Card>
    </div>
  );
}
