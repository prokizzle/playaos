import Link from "next/link";
import { redirect } from "next/navigation";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { getCampServices } from "@playa-os/portal-data/camp-services";
import { Button, Card } from "@playaos/ui-kit";
import { Settings } from "lucide-react";

import { createCampService, deleteCampService, updateCampService } from "./actions";
import { ManageCampServicesClient } from "./manage-services-client";
export default async function CampServicesSettingsPage() {
  const { orgId } = await requireAdminContext();
  const hasAccess = await hasAdminRole("operations");
  if (!hasAccess) {
    redirect("/admin");
  }

  const services = await getCampServices(orgId, false);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Camp Services</h1>
          <p className="mt-1 text-base-content/60 text-sm">
            Configure public services (e.g. Kitchen, Bike Fleet). Each service can have shift coverage, inventory,
            planning tools, and tasks. Link shift types, inventory items, and tasks to a service from their respective
            pages.
          </p>
        </div>
        <Button asChild variant="ghost" size="sm" className="gap-1 text-base-content/60">
          <Link href="/admin/settings">
            <Settings className="h-4 w-4" />
            Back to Settings
          </Link>
        </Button>
      </div>

      <ManageCampServicesClient
        services={services}
        onCreate={createCampService}
        onUpdate={updateCampService}
        onDelete={deleteCampService}
      />

      <Card title="Where to link services">
        <ul className="list-inside list-disc space-y-1 text-base-content/70 text-sm">
          <li>
            <Link href="/admin/shifts" className="link-hover link text-primary">
              Shifts
            </Link>
            — Manage shift types → assign a &quot;Service&quot; to each type.
          </li>
          <li>
            <Link href="/admin/inventory" className="link-hover link text-primary">
              Inventory
            </Link>
            — Edit items → assign a &quot;Service&quot; (when supported in the form).
          </li>
          <li>
            <Link href="/admin/tasks" className="link-hover link text-primary">
              Tasks
            </Link>
            — Edit tasks → assign a &quot;Service&quot; (when supported in the form).
          </li>
        </ul>
      </Card>
    </div>
  );
}
