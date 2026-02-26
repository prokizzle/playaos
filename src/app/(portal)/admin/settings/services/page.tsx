import Link from "next/link";
import { redirect } from "next/navigation";

import { Settings } from "lucide-react";

import { hasAdminRole } from "@/lib/auth/roles";
import { getCampServices } from "@/lib/camp-services";

import { createCampService, updateCampService, deleteCampService } from "./actions";
import { ManageCampServicesClient } from "./manage-services-client";

export default async function CampServicesSettingsPage() {
  const hasAccess = await hasAdminRole("operations");
  if (!hasAccess) {
    redirect("/admin");
  }

  const services = await getCampServices(false);

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Camp Services</h1>
          <p className="mt-1 text-base-content/60 text-sm">
            Configure public services (e.g. Kitchen, Bike Fleet). Each service can have shift coverage, inventory,
            planning tools, and tasks. Link shift types, inventory items, and tasks to a service from their respective
            pages.
          </p>
        </div>
        <Link href="/admin/settings" className="btn btn-ghost btn-sm gap-1 text-base-content/60">
          <Settings className="h-4 w-4" />
          Back to Settings
        </Link>
      </div>

      <ManageCampServicesClient
        services={services}
        onCreate={createCampService}
        onUpdate={updateCampService}
        onDelete={deleteCampService}
      />

      <div className="rounded-lg border border-base-300 bg-base-200/50 p-4">
        <h2 className="font-semibold text-sm">Where to link services</h2>
        <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-base-content/70">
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
      </div>
    </div>
  );
}
