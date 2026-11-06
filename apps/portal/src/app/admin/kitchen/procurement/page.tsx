import { requireAdminContext } from "@playa-os/portal-auth/context";
import { Card } from "@playaos/ui-kit";
import { Building2 } from "lucide-react";

import { requireEventFeature } from "@/lib/event-features";

export default async function KitchenProcurementPage() {
  await requireAdminContext();
  await requireEventFeature("KitchenManagement", "admin");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">Kitchen Procurement</h1>
        <p className="text-base-content/60">Track food purchases and vendor orders</p>
      </div>

      <Card>
        <div className="text-center">
          <Building2 className="mx-auto h-12 w-12 text-base-content/40" />
          <h2 className="font-semibold text-lg">Coming Soon</h2>
          <p className="text-base-content/60">
            This section will include food vendor management, purchase orders, and delivery scheduling.
          </p>
        </div>
      </Card>
    </div>
  );
}
