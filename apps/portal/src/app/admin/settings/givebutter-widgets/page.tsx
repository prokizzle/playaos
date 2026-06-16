import { redirect } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";

import { loadWidgetSettings } from "./data";
import { WidgetCategorySection } from "./widget-category-section";

export default async function AdminGivebutterWidgetsPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId } = await requireOrgContext();
  const year = await getActiveCampYear(orgId);
  const sections = await loadWidgetSettings(orgId, year);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-bold text-2xl">Givebutter Widgets</h1>
        <p className="text-base-content/60">
          Configure which Givebutter payment widget is shown for each dues tier, RV add-on, and donation. Only the
          widget ID is needed (the short alphanumeric code from Givebutter).
        </p>
      </div>

      {sections.map((section) => (
        <WidgetCategorySection key={section.category} section={section} />
      ))}
    </div>
  );
}
