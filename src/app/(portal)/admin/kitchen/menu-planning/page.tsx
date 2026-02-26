import { notFound } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

import { MenuPlanningClient } from "./menu-planning-client";

interface MenuItemInput {
  id: string;
  date: string;
  meal_type: string;
  name: string;
  description: string | null;
  is_vegan: boolean | null;
  is_vegetarian: boolean | null;
  is_gluten_free: boolean | null;
  prep_notes: string | null;
  station_assignment: string | null;
  lead_assignment: string | null;
  year: number;
  ingredients: {
    id: string;
    ingredient: string;
    quantity_per_person: number | null;
    unit: string | null;
    notes: string | null;
  }[];
}

interface DailyNoteInput {
  date: string;
  notes: string | null;
  headcount_estimate: number | null;
}

export default async function MenuPlanningPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Fetch all menu items with ingredients
  const { data: menuItems } = await supabase
    .from("menu_items")
    .select(`
      *,
      ingredients:menu_ingredients(*)
    `)
    .eq("year", year)
    .order("date", { ascending: true })
    .order("meal_type", { ascending: true });

  // Fetch daily notes
  const { data: dailyNotes } = await supabase
    .from("kitchen_daily_notes")
    .select("*")
    .eq("year", year)
    .order("date", { ascending: true });

  // Fetch event dates for reference
  const { data: eventDates } = await supabase
    .from("important_dates")
    .select("date, title")
    .eq("year", year)
    .eq("category", "event")
    .order("date", { ascending: true });

  // Get headcounts for each day
  const { data: headcounts } = await supabase.from("daily_headcount").select("date_value, total_present");

  if (!menuItems) {
    notFound();
  }

  // Transform data
  const transformedItems: MenuItemInput[] = menuItems.map((item) => ({
    ...item,
    prep_notes: item.prep_notes ?? null,
    station_assignment: item.station_assignment ?? null,
    lead_assignment: item.lead_assignment ?? null,
    ingredients: item.ingredients || [],
  }));

  const transformedNotes: Record<string, DailyNoteInput> = {};
  for (const note of dailyNotes || []) {
    transformedNotes[note.date] = {
      date: note.date,
      notes: note.notes,
      headcount_estimate: note.headcount_estimate,
    };
  }

  const transformedHeadcounts: Record<string, number> = {};
  for (const hc of headcounts || []) {
    if (hc.date_value) {
      transformedHeadcounts[hc.date_value] = hc.total_present ?? 0;
    }
  }

  return (
    <MenuPlanningClient
      menuItems={transformedItems}
      dailyNotes={transformedNotes}
      eventDates={eventDates || []}
      headcounts={transformedHeadcounts}
      year={year}
    />
  );
}
