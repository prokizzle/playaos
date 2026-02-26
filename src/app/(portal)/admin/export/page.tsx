import { ChefHat, Download, FileDown, Hammer, Package, Sheet, ShoppingCart, Zap } from "lucide-react";
import type { Metadata } from "next";

import { createClient } from "@/lib/supabase/server";

import { ExportButtons, SyncCamperInfoButton, SyncPurchaseListButton } from "./export-buttons";

export const metadata: Metadata = {
  title: "Ops Binder Export | Admin",
  description: "Generate fail-safe hard copies for offline playa use",
};

export default async function ExportPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get counts for preview
  const { count: memberCount } = await supabase
    .from("member_camp_years")
    .select("id", { count: "exact", head: true })
    .eq("year", year);

  const { count: vendorCount } = await supabase
    .from("vendors")
    .select("id", { count: "exact", head: true })
    .eq("year", year);

  const { count: menuCount } = await supabase
    .from("menu_items")
    .select("id", { count: "exact", head: true })
    .eq("year", year);

  const { count: shelterCount } = await supabase
    .from("shelters")
    .select("id", { count: "exact", head: true })
    .eq("year", year);

  const { count: taskCount } = await supabase
    .from("tasks")
    .select("id", { count: "exact", head: true })
    .eq("year", year);

  const { count: inventoryCount } = await supabase
    .from("inventory_items")
    .select("id", { count: "exact", head: true })
    .eq("year", year);

  return (
    <div className="space-y-8">
      {/* Header */}
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <FileDown className="h-6 w-6" />
          Ops Binder Export
        </h1>
        <p className="mt-1 text-base-content/60">Generate fail-safe hard copies for offline use on the playa</p>
      </div>

      {/* Export All Button */}
      <div className="card border-2 border-primary bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Download className="h-5 w-5 text-primary" />
            Export All for Ops Binder
          </h2>
          <p className="text-base-content/60 text-sm">Download all packets as a ZIP file ready for printing</p>
          <ExportButtons type="all" />
        </div>
      </div>

      {/* Google Sheets Sync */}
      <div className="grid gap-6 md:grid-cols-2">
        <div className="card border-2 border-secondary bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Sheet className="h-5 w-5 text-secondary" />
              Camper Info Sheet
            </h2>
            <p className="text-base-content/60 text-sm">
              Push roster to the &ldquo;2025 Camp Roster&rdquo; tab — clears and rewrites all rows
            </p>
            <div className="text-base-content/60 text-sm">
              <ul className="list-inside list-disc space-y-1">
                <li>Active members ({memberCount ?? 0} campers)</li>
                <li>Shelter assignments, shifts, dues status</li>
                <li>Emergency contacts and ticket info</li>
              </ul>
            </div>
            <SyncCamperInfoButton />
          </div>
        </div>

        <div className="card border-2 border-secondary bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <ShoppingCart className="h-5 w-5 text-secondary" />
              Purchase List Sheet
            </h2>
            <p className="text-base-content/60 text-sm">
              Push inventory needs to the &ldquo;2025 - Need to Purchase?&rdquo; tab
            </p>
            <div className="text-base-content/60 text-sm">
              <ul className="list-inside list-disc space-y-1">
                <li>Items needing purchase from inventory</li>
                <li>Quantities, costs, and purchase URLs</li>
              </ul>
            </div>
            <SyncPurchaseListButton />
          </div>
        </div>
      </div>

      {/* Individual Packets */}
      <div className="grid gap-6 md:grid-cols-2">
        {/* Master Packet */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Package className="h-5 w-5 text-info" />
              Master Packet
            </h2>
            <p className="text-base-content/60 text-sm">Roster with emergency contacts and vendor contracts</p>
            <div className="text-base-content/60 text-sm">
              <ul className="list-inside list-disc space-y-1">
                <li>Member roster ({memberCount ?? 0} members)</li>
                <li>Emergency contacts</li>
                <li>Vendor contracts ({vendorCount ?? 0} vendors)</li>
              </ul>
            </div>
            <ExportButtons type="master" />
          </div>
        </div>

        {/* Kitchen Packet */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <ChefHat className="h-5 w-5 text-warning" />
              Kitchen Packet
            </h2>
            <p className="text-base-content/60 text-sm">Daily headcount matrix and dietary reports</p>
            <div className="text-base-content/60 text-sm">
              <ul className="list-inside list-disc space-y-1">
                <li>Daily headcount by meal</li>
                <li>Dietary restrictions summary</li>
                <li>Menu items ({menuCount ?? 0} items)</li>
              </ul>
            </div>
            <ExportButtons type="kitchen" />
          </div>
        </div>

        {/* Infrastructure Packet */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Zap className="h-5 w-5 text-success" />
              Infrastructure Packet
            </h2>
            <p className="text-base-content/60 text-sm">Power grid load sheets and shelter/RV maps</p>
            <div className="text-base-content/60 text-sm">
              <ul className="list-inside list-disc space-y-1">
                <li>Shelter list ({shelterCount ?? 0} shelters)</li>
                <li>RV power requirements</li>
              </ul>
            </div>
            <ExportButtons type="infrastructure" />
          </div>
        </div>

        {/* Build/Strike Packet */}
        <div className="card bg-base-100 shadow">
          <div className="card-body">
            <h2 className="card-title flex items-center gap-2">
              <Hammer className="h-5 w-5 text-secondary" />
              Build/Strike Packet
            </h2>
            <p className="text-base-content/60 text-sm">Container loading manifests and task lists</p>
            <div className="text-base-content/60 text-sm">
              <ul className="list-inside list-disc space-y-1">
                <li>Build/Strike tasks ({taskCount ?? 0} tasks)</li>
                <li>Inventory manifests ({inventoryCount ?? 0} items)</li>
                <li>Container loading order</li>
              </ul>
            </div>
            <ExportButtons type="build_strike" />
          </div>
        </div>
      </div>
    </div>
  );
}
