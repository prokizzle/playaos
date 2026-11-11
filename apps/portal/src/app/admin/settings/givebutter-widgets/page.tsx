import { redirect } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { getRequestEventScope } from "@/lib/request-event-scope";

import { loadWidgetSettings } from "./data";
import { WidgetCategorySection } from "./widget-category-section";

export default async function AdminGivebutterWidgetsPage() {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin");
  }

  const { orgId, profileId, role } = await requireOrgContext();
  // Finance delegates (role "member" + adminRoles ["finance"]) passed the gate above.
  const resolved = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, hasFinance), "manage");
  if (resolved.kind !== "event" && resolved.kind !== "annual") {
    return (
      <AdminScopeUnavailable
        scope={resolved}
        action="/admin/settings/givebutter-widgets"
        feature="Givebutter widgets"
      />
    );
  }
  // The request scope supplies the year (playa-0i3qp.11.5.8): an event's own year, or the annual year.
  const selectedEvent = resolved.kind === "event" ? resolved.event : undefined;
  const sections = await loadWidgetSettings(orgId, resolved.year, selectedEvent?.id);
  const scope = { eventId: selectedEvent?.id ?? null, year: resolved.year };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-bold text-2xl">Givebutter Widgets</h1>
        <p className="text-base-content/60">
          Configure which Givebutter payment widget is shown for each dues tier, RV add-on, and donation. Only the
          widget ID is needed (the short alphanumeric code from Givebutter).
          {selectedEvent
            ? ` These settings apply to ${selectedEvent.name}.`
            : ` These settings apply to ${resolved.year}.`}
        </p>
      </div>

      {sections.map((section) => (
        <WidgetCategorySection key={section.category} section={section} scope={scope} />
      ))}
    </div>
  );
}
