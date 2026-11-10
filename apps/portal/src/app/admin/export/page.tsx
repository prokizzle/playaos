import { dbAdmin } from "@playa-os/db/client";
import { inventoryItems, menuItems, shelters, tasks, vendors } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { Card } from "@playaos/ui-kit";
import { and, eq, sql } from "drizzle-orm";
import { ChefHat, Download, FileDown, Hammer, Package, Sheet, Zap } from "lucide-react";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";
import { listScopeAttendees } from "@/lib/scope-attendees";

import { ExportButtons, SyncAllSheetsButton } from "./export-buttons";
import {
  inventoryScopeWhere,
  menuScopeWhere,
  shelterExportWhere,
  taskScopeWhere,
  vendorScopeWhere,
} from "./export-scope";

export const metadata: Metadata = {
  title: "Ops Binder Export | Admin",
  description: "Generate fail-safe hard copies for offline playa use",
};

export default async function ExportPage() {
  // V2: admin entry-gate (was requireOrgContext).
  const { orgId, profileId, role } = await requireAdminContext();

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-8">
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <FileDown className="h-6 w-6" />
          Ops Binder Export
        </h1>
        <AdminScopeUnavailable scope={scope} action="/admin/export" feature="exports" />
      </div>
    );
  }
  const scopeToken = eventScopeToken(scope);

  // Counts for the preview, read with the same filters the packets export.
  const count = sql<number>`count(*)`;
  const [attendees, [vendorCountRow], [menuCountRow], [shelterCountRow], [taskCountRow], [inventoryCountRow]] =
    await Promise.all([
      listScopeAttendees(orgId, scope),
      dbAdmin.select({ count }).from(vendors).where(vendorScopeWhere(orgId, scope)),
      dbAdmin.select({ count }).from(menuItems).where(menuScopeWhere(orgId, scope)),
      dbAdmin
        .select({ count })
        .from(shelters)
        .where(and(eq(shelters.orgId, orgId), shelterExportWhere(scope))),
      dbAdmin.select({ count }).from(tasks).where(taskScopeWhere(orgId, scope)),
      dbAdmin.select({ count }).from(inventoryItems).where(inventoryScopeWhere(orgId, scope)),
    ]);

  const memberCount = attendees.length;
  const vendorCount = Number(vendorCountRow?.count ?? 0);
  const menuCount = Number(menuCountRow?.count ?? 0);
  const shelterCount = Number(shelterCountRow?.count ?? 0);
  const taskCount = Number(taskCountRow?.count ?? 0);
  const inventoryCount = Number(inventoryCountRow?.count ?? 0);

  return (
    <div key={scopeToken} className="space-y-8">
      {/* Header */}
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <FileDown className="h-6 w-6" />
          Ops Binder Export
        </h1>
        <p className="mt-1 text-base-content/60">Generate fail-safe hard copies for offline use on the playa</p>
      </div>

      {/* Export All Button */}
      <Card title="Export All for Ops Binder">
        <div className="flex items-center gap-2 font-semibold text-primary">
          <Download className="h-5 w-5" />
          <span>Download all packets as separate CSV files ready for printing</span>
        </div>
        <div className="mt-4">
          <ExportButtons type="all" scopeToken={scopeToken} />
        </div>
      </Card>

      {/* Google Sheets Sync */}
      <Card title="Google Sheets Export">
        <div className="flex items-center gap-2 text-secondary">
          <Sheet className="h-5 w-5" />
          <p className="text-base-content/60 text-sm">
            {/* The sheet sync is not event-scoped yet (playa-0i3qp.11.2.56); it reads the active camp year. */}
            Sync the camp's active camp year to all seven tabs: Members, Shift signups, Shelters, Power, Headcount,
            Dietary, and Menu. This clears and rewrites each tab.
          </p>
        </div>
        <p className="mt-2 text-base-content/60 text-sm">
          Uses this camp’s configured SheetDB integration. Create the exact tab names and header rows before syncing.
        </p>
        <div className="mt-4">
          <SyncAllSheetsButton />
        </div>
      </Card>

      {/* Individual Packets */}
      <div className="grid gap-6 md:grid-cols-2">
        {/* Master Packet */}
        <Card title="Master Packet">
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
            <ExportButtons type="master" scopeToken={scopeToken} />
          </div>
        </Card>

        {/* Kitchen Packet */}
        <Card title="Kitchen Packet">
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
            <ExportButtons type="kitchen" scopeToken={scopeToken} />
          </div>
        </Card>

        {/* Infrastructure Packet */}
        <Card title="Infrastructure Packet">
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
            <ExportButtons type="infrastructure" scopeToken={scopeToken} />
          </div>
        </Card>

        {/* Build/Strike Packet */}
        <Card title="Build/Strike Packet">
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
            <ExportButtons type="build_strike" scopeToken={scopeToken} />
          </div>
        </Card>
      </div>
    </div>
  );
}
