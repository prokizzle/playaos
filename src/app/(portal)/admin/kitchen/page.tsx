import Link from "next/link";

import { AlertTriangle, Calendar, ChefHat, Sparkles, Utensils } from "lucide-react";
import type { Metadata } from "next";

import { createClient } from "@/lib/supabase/server";

import { DailyAlerts } from "./daily-alerts";
import { IngredientSummary } from "./ingredient-summary";
import { MenuBuilder } from "./menu-builder";

export const metadata: Metadata = {
  title: "Kitchen Operations | Admin",
  description: "Manage menus, ingredients, and dietary alerts",
};

export default async function KitchenPage() {
  const supabase = await createClient();

  // Get current year
  const currentYear = new Date().getFullYear();

  // Fetch menu items for current year
  const { data: menuItems } = await supabase
    .from("menu_items")
    .select(`
      *,
      ingredients:menu_ingredients(*)
    `)
    .eq("year", currentYear)
    .order("date", { ascending: true })
    .order("meal_type", { ascending: true });

  // Fetch daily notes
  const { data: dailyNotes } = await supabase
    .from("kitchen_daily_notes")
    .select("*")
    .eq("year", currentYear)
    .order("date", { ascending: true });

  // Fetch allergy alerts view
  const { data: allergyAlerts } = await supabase.from("kitchen_allergy_alerts").select("*").eq("year", currentYear);

  // Fetch daily headcount from existing view for context
  const { data: headcounts } = await supabase.from("daily_headcount").select("*");

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="flex items-center gap-2 font-bold text-2xl">
            <ChefHat className="h-6 w-6" />
            Kitchen Operations
          </h1>
          <p className="mt-1 text-base-content/60">Plan menus, track ingredients, and monitor dietary needs</p>
        </div>
        <Link href="/admin/kitchen/briefing" className="btn btn-primary btn-sm gap-2">
          <Sparkles className="h-4 w-4" />
          AI Briefing
        </Link>
      </div>

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-primary" />
              <span className="text-base-content/60 text-sm">Menu Items</span>
            </div>
            <p className="font-bold text-2xl">{menuItems?.length ?? 0}</p>
          </div>
        </div>

        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <Utensils className="h-5 w-5 text-secondary" />
              <span className="text-base-content/60 text-sm">Daily Notes</span>
            </div>
            <p className="font-bold text-2xl">{dailyNotes?.length ?? 0}</p>
          </div>
        </div>

        <div className="card bg-base-200">
          <div className="card-body">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-warning" />
              <span className="text-base-content/60 text-sm">Days with Alerts</span>
            </div>
            <p className="font-bold text-2xl">{allergyAlerts?.length ?? 0}</p>
          </div>
        </div>
      </div>

      {/* Allergy Alerts Section */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-lg">
          <AlertTriangle className="h-5 w-5 text-warning" />
          Daily Dietary Alerts
        </h2>
        <DailyAlerts alerts={allergyAlerts ?? []} headcounts={headcounts ?? []} />
      </section>

      {/* Menu Builder Section */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-lg">
          <ChefHat className="h-5 w-5 text-primary" />
          Menu Builder
        </h2>
        <MenuBuilder menuItems={menuItems ?? []} />
      </section>

      {/* Ingredient Summary Section */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 font-semibold text-lg">
          <Utensils className="h-5 w-5 text-secondary" />
          Ingredient Summary
        </h2>
        <IngredientSummary menuItems={menuItems ?? []} headcounts={headcounts ?? []} />
      </section>
    </div>
  );
}
