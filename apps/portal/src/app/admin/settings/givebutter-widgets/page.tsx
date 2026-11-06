import { redirect } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";

import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { getRequestEventContext } from "@/lib/request-event-context";

import { loadWidgetSettings } from "./data";
import { WidgetCategorySection } from "./widget-category-section";

export default async function AdminGivebutterWidgetsPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId, profileId, role } = await requireOrgContext();
  // Finance delegates (role "member" + adminRoles ["finance"]) passed the gate above.
  const selectedEvent = await getRequestEventContext(
    delegatedScopeActor({ orgId, profileId, role }, hasFinance),
    "manage",
  );
  const year = selectedEvent?.startDate ? Number(selectedEvent.startDate.slice(0, 4)) : await getActiveCampYear(orgId);
  const sections = await loadWidgetSettings(orgId, year, selectedEvent?.id);
  const scope = { eventId: selectedEvent?.id ?? null, year };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-bold text-2xl">Givebutter Widgets</h1>
        <p className="text-base-content/60">
          Configure which Givebutter payment widget is shown for each dues tier, RV add-on, and donation. Only the
          widget ID is needed (the short alphanumeric code from Givebutter).
          {selectedEvent
            ? ` These settings apply to ${selectedEvent.name}.`
            : " These settings apply to the active camp year."}
        </p>
      </div>

      {sections.map((section) => (
        <WidgetCategorySection key={section.category} section={section} scope={scope} />
      ))}
    </div>
  );
}
