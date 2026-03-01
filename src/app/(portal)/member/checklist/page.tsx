import Image from "next/image";
import { redirect } from "next/navigation";

import { getLogoProps } from "@/lib/sanity/site-settings";
import { createClient } from "@/lib/supabase/server";

import { Checklist } from "./checklist";

interface Category {
  id: string;
  name: string;
  sort_order: number;
}

interface Item {
  id: string;
  category_id: string;
  name: string;
  notes: string | null;
  priority: string | null;
  first_timer_only: boolean;
  sort_order: number;
}

export default async function MemberChecklistPage() {
  const [supabase, logo] = await Promise.all([createClient(), getLogoProps()]);

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const year = new Date().getFullYear();

  // Check if member is a first-timer (never been to Burning Man before)
  const { data: profile } = await supabase.from("profiles").select("burning_man_before").eq("id", user.id).single();

  const isFirstTimer = profile?.burning_man_before === false;

  // Get categories
  const { data: categoriesData } = await supabase
    .from("checklist_categories")
    .select("id, name, sort_order")
    .order("sort_order");
  const categories: Category[] = (categoriesData ?? []).map((c) => ({
    ...c,
    sort_order: c.sort_order ?? 0,
  }));

  // Get template items (filter first_timer_only based on profile)
  let itemsQuery = supabase
    .from("checklist_items")
    .select("id, category_id, name, notes, priority, first_timer_only, sort_order")
    .order("sort_order");

  if (!isFirstTimer) {
    itemsQuery = itemsQuery.eq("first_timer_only", false);
  }

  const { data: itemsData } = await itemsQuery;
  const items: Item[] = (itemsData ?? []).map((i) => ({
    ...i,
    sort_order: i.sort_order ?? 0,
    first_timer_only: i.first_timer_only ?? false,
  }));

  // Get member's progress
  const { data: progressData } = await supabase
    .from("member_checklist_progress")
    .select("item_id, completed")
    .eq("user_id", user.id)
    .eq("year", year);
  const progressMap = new Map((progressData ?? []).map((p) => [p.item_id, p.completed]));

  // Get custom items
  const { data: customItemsData } = await supabase
    .from("member_custom_checklist_items")
    .select("id, category_id, name, completed")
    .eq("user_id", user.id)
    .eq("year", year);

  // Build combined items list
  const templateItems = items.map((item) => ({
    id: item.id,
    category_id: item.category_id,
    name: item.name,
    notes: item.notes,
    priority: item.priority,
    first_timer_only: item.first_timer_only,
    completed: progressMap.get(item.id) ?? false,
    isCustom: false,
  }));

  const customItems = (customItemsData ?? []).map((item) => ({
    id: item.id,
    category_id: item.category_id,
    name: item.name,
    notes: null,
    priority: null,
    first_timer_only: false,
    completed: item.completed ?? false,
    isCustom: true,
  }));

  const allItems = [...templateItems, ...customItems];

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center gap-4">
        <Image
          src={logo.src}
          alt={logo.alt}
          width={1200}
          height={1200}
          className="h-16 w-16 object-contain sm:h-20 sm:w-20"
        />
        <div>
          <h1 className="font-bold text-2xl">Preparation Checklist</h1>
          <p className="text-base-content/60">Track your pre-departure and post-event tasks</p>
        </div>
      </div>

      <Checklist categories={categories} items={allItems} />
    </div>
  );
}
