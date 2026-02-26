import { redirect } from "next/navigation";

import type { Metadata } from "next";

import { requireAuth } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

import { YearCards } from "./year-cards";

export const metadata: Metadata = {
  title: "Camp Years | Admin Settings",
};

export default async function YearsSettingsPage() {
  const user = await requireAuth();
  const supabase = createServiceClient();

  // Check if user is an admin
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single();

  if (!profile || !["admin", "super_admin"].includes(profile.role ?? "")) {
    redirect("/member/dashboard");
  }

  // Fetch all camp years
  const { data: years } = await supabase.from("camp_years").select("*").order("year", { ascending: false });

  // Fetch summary counts for each year
  const yearList = years ?? [];
  const yearNumbers = yearList.map((y) => y.year);

  const stats: Record<number, { vendors: number; inventory: number; discounts: number; dates: number }> = {};

  for (const yr of yearNumbers) {
    const [v, i, d, dt] = await Promise.all([
      supabase.from("vendors").select("id", { count: "exact", head: true }).eq("year", yr),
      supabase.from("inventory_items").select("id", { count: "exact", head: true }).eq("year", yr),
      supabase.from("discount_codes").select("id", { count: "exact", head: true }).eq("year", yr),
      supabase.from("important_dates").select("id", { count: "exact", head: true }).eq("year", yr),
    ]);
    stats[yr] = {
      vendors: v.count ?? 0,
      inventory: i.count ?? 0,
      discounts: d.count ?? 0,
      dates: dt.count ?? 0,
    };
  }

  // Check which years have a "next year" already
  const yearSet = new Set(yearNumbers);

  const yearsWithContext = yearList.map((y) => ({
    ...y,
    hasNextYear: yearSet.has(y.year + 1),
    stats: stats[y.year] ?? { vendors: 0, inventory: 0, discounts: 0, dates: 0 },
  }));

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-bold text-2xl text-base-content">Camp Years</h1>
        <p className="mt-1 text-base-content/70">
          Manage year lifecycle — finalize completed years and roll data forward to start planning the next one.
        </p>
      </div>

      <YearCards years={yearsWithContext} />
    </div>
  );
}
