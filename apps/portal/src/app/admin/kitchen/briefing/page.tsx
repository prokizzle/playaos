import { db } from "@playa-os/db/client";
import { dailyHeadcount, menuItems } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { and, asc, eq, gte } from "drizzle-orm";
import { ChefHat, Sparkles } from "lucide-react";
import type { Metadata } from "next";

import { BriefingGenerator } from "./briefing-generator";

export const metadata: Metadata = {
  title: "Kitchen Briefing | Admin",
  description: "AI-generated kitchen prep briefings",
};

export default async function KitchenBriefingPage() {
  const { orgId } = await requireAdminContext();
  const year = new Date().getFullYear();

  // Get upcoming dates with menu items
  const menuItemRows = await db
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
        gte(menuItems.date, new Date().toISOString().split("T")[0]),
      ),
    )
    .orderBy(asc(menuItems.date), asc(menuItems.mealType));

  // Get daily headcount data
  const headcountRows = await db.select().from(dailyHeadcount).where(eq(dailyHeadcount.orgId, orgId));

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
      {/* Header */}
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <ChefHat className="h-6 w-6" />
          Kitchen Prep Briefing
          <Sparkles className="h-5 w-5 text-warning" />
        </h1>
        <p className="mt-1 text-base-content/60">AI-generated daily briefings for the kitchen lead</p>
      </div>

      {/* Briefing Generator */}
      <SectionCard title="Generate Briefing">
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
      </SectionCard>
    </div>
  );
}
