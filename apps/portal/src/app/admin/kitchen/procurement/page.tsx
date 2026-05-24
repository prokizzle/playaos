import { requireAdminContext } from "@playa-os/portal-auth/context";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";
import { Building2 } from "lucide-react";

export default async function KitchenProcurementPage() {
  await requireAdminContext();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">Kitchen Procurement</h1>
        <p className="text-base-content/60">Track food purchases and vendor orders</p>
      </div>

      <SectionCard>
        <div className="card-body text-center">
          <Building2 className="mx-auto h-12 w-12 text-base-content/40" />
          <h2 className="card-title justify-center">Coming Soon</h2>
          <p className="text-base-content/60">
            This section will include food vendor management, purchase orders, and delivery scheduling.
          </p>
        </div>
      </SectionCard>
    </div>
  );
}
