import { db } from "@playa-os/db/client";
import { inventoryItems, memberCampYears, menuItems, shelters, tasks, vendors } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { and, eq, sql } from "drizzle-orm";
import { ChefHat, Download, FileDown, Hammer, Package, Sheet, ShoppingCart, Zap } from "lucide-react";
import type { Metadata } from "next";

import { ExportButtons, SyncCamperInfoButton, SyncPurchaseListButton } from "./export-buttons";

export const metadata: Metadata = {
  title: "Ops Binder Export | Admin",
  description: "Generate fail-safe hard copies for offline playa use",
};

export default async function ExportPage() {
  // V2: admin entry-gate (was requireOrgContext).
  const { orgId } = await requireAdminContext();

  // V3: derive year from camp's active year, not server clock.
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    return (
      <div className="space-y-8">
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <FileDown className="h-6 w-6" />
          Ops Binder Export
        </h1>
        <SectionCard>
          <p className="text-base-content/60">No active camp year — set one in Bookkeeping to enable exports.</p>
        </SectionCard>
      </div>
    );
  }
  const year = activeYear.year;

  // Get counts for preview
  const [memberCountRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(memberCampYears)
    .where(and(eq(memberCampYears.orgId, orgId), eq(memberCampYears.year, year)));

  const [vendorCountRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(vendors)
    .where(and(eq(vendors.orgId, orgId), eq(vendors.year, year)));

  const [menuCountRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(menuItems)
    .where(and(eq(menuItems.orgId, orgId), eq(menuItems.year, year)));

  const [shelterCountRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(shelters)
    .where(and(eq(shelters.orgId, orgId), eq(shelters.year, year)));

  const [taskCountRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(tasks)
    .where(and(eq(tasks.orgId, orgId), eq(tasks.year, year)));

  const [inventoryCountRow] = await db
    .select({ count: sql<number>`count(*)` })
    .from(inventoryItems)
    .where(and(eq(inventoryItems.orgId, orgId), eq(inventoryItems.year, year)));

  const memberCount = Number(memberCountRow?.count ?? 0);
  const vendorCount = Number(vendorCountRow?.count ?? 0);
  const menuCount = Number(menuCountRow?.count ?? 0);
  const shelterCount = Number(shelterCountRow?.count ?? 0);
  const taskCount = Number(taskCountRow?.count ?? 0);
  const inventoryCount = Number(inventoryCountRow?.count ?? 0);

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
      <SectionCard title="Export All for Ops Binder">
        <div className="flex items-center gap-2 font-semibold text-primary">
          <Download className="h-5 w-5" />
          <span>Download all packets as separate CSV files ready for printing</span>
        </div>
        <div className="mt-4">
          <ExportButtons type="all" />
        </div>
      </SectionCard>

      {/* Google Sheets Sync */}
      <div className="grid gap-6 md:grid-cols-2">
        <SectionCard title="Camper Info Sheet">
          <div className="flex items-center gap-2 text-secondary">
            <Sheet className="h-5 w-5" />
            <p className="text-base-content/60 text-sm">
              Push roster to the &ldquo;{year} Camp Roster&rdquo; tab — clears and rewrites all rows
            </p>
          </div>
          <div className="mt-2 text-base-content/60 text-sm">
            <ul className="list-inside list-disc space-y-1">
              <li>Active members ({memberCount} campers)</li>
              <li>Shelter assignments, shifts, dues status</li>
              <li>Emergency contacts and ticket info</li>
            </ul>
          </div>
          <div className="mt-4">
            <SyncCamperInfoButton />
          </div>
        </SectionCard>

        <SectionCard title="Purchase List Sheet">
          <div className="flex items-center gap-2 text-secondary">
            <ShoppingCart className="h-5 w-5" />
            <p className="text-base-content/60 text-sm">
              Push inventory needs to the &ldquo;{year} - Need to Purchase?&rdquo; tab
            </p>
          </div>
          <div className="mt-2 text-base-content/60 text-sm">
            <ul className="list-inside list-disc space-y-1">
              <li>Items needing purchase from inventory</li>
              <li>Quantities, costs, and purchase URLs</li>
            </ul>
          </div>
          <div className="mt-4">
            <SyncPurchaseListButton />
          </div>
        </SectionCard>
      </div>

      {/* Individual Packets */}
      <div className="grid gap-6 md:grid-cols-2">
        {/* Master Packet */}
        <SectionCard title="Master Packet">
          <div className="flex items-center gap-2 text-info">
            <Package className="h-5 w-5" />
            <p className="text-base-content/60 text-sm">Roster with emergency contacts and vendor contracts</p>
          </div>
          <div className="mt-2 text-base-content/60 text-sm">
            <ul className="list-inside list-disc space-y-1">
              <li>Member roster ({memberCount} members)</li>
              <li>Emergency contacts</li>
              <li>Vendor contracts ({vendorCount} vendors)</li>
            </ul>
          </div>
          <div className="mt-4">
            <ExportButtons type="master" />
          </div>
        </SectionCard>

        {/* Kitchen Packet */}
        <SectionCard title="Kitchen Packet">
          <div className="flex items-center gap-2 text-warning">
            <ChefHat className="h-5 w-5" />
            <p className="text-base-content/60 text-sm">Daily headcount matrix and dietary reports</p>
          </div>
          <div className="mt-2 text-base-content/60 text-sm">
            <ul className="list-inside list-disc space-y-1">
              <li>Daily headcount by meal</li>
              <li>Dietary restrictions summary</li>
              <li>Menu items ({menuCount} items)</li>
            </ul>
          </div>
          <div className="mt-4">
            <ExportButtons type="kitchen" />
          </div>
        </SectionCard>

        {/* Infrastructure Packet */}
        <SectionCard title="Infrastructure Packet">
          <div className="flex items-center gap-2 text-success">
            <Zap className="h-5 w-5" />
            <p className="text-base-content/60 text-sm">Power grid load sheets and shelter/RV maps</p>
          </div>
          <div className="mt-2 text-base-content/60 text-sm">
            <ul className="list-inside list-disc space-y-1">
              <li>Shelter list ({shelterCount} shelters)</li>
              <li>RV power requirements</li>
            </ul>
          </div>
          <div className="mt-4">
            <ExportButtons type="infrastructure" />
          </div>
        </SectionCard>

        {/* Build/Strike Packet */}
        <SectionCard title="Build/Strike Packet">
          <div className="flex items-center gap-2 text-secondary">
            <Hammer className="h-5 w-5" />
            <p className="text-base-content/60 text-sm">Container loading manifests and task lists</p>
          </div>
          <div className="mt-2 text-base-content/60 text-sm">
            <ul className="list-inside list-disc space-y-1">
              <li>Build/Strike tasks ({taskCount} tasks)</li>
              <li>Inventory manifests ({inventoryCount} items)</li>
              <li>Container loading order</li>
            </ul>
          </div>
          <div className="mt-4">
            <ExportButtons type="build_strike" />
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
