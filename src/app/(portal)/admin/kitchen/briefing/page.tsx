import { ChefHat, Sparkles } from "lucide-react";
import type { Metadata } from "next";

import { createClient } from "@/lib/supabase/server";

import { BriefingGenerator } from "./briefing-generator";

export const metadata: Metadata = {
  title: "Kitchen Briefing | Admin",
  description: "AI-generated kitchen prep briefings",
};

export default async function KitchenBriefingPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get upcoming dates with menu items
  const { data: menuItems } = await supabase
    .from("menu_items")
    .select("date, meal_type, name, description")
    .eq("year", year)
    .gte("date", new Date().toISOString().split("T")[0])
    .order("date")
    .order("meal_type");

  // Get daily headcount data
  const { data: headcounts } = await supabase.from("daily_headcount").select("*");

  // Group menu items by date
  const menuByDate = (menuItems || []).reduce<
    Record<string, { date: string; meal_type: string; name: string; description: string | null }[]>
  >((acc, item) => {
    const existing = acc[item.date];
    if (existing) {
      existing.push(item);
    } else {
      acc[item.date] = [item];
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
  const headcountByDate = (headcounts || []).reduce<Record<string, Headcount>>((acc, h) => {
    if (h.date_value) acc[h.date_value] = h;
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
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title">Generate Briefing</h2>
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
        </div>
      </div>
    </div>
  );
}
