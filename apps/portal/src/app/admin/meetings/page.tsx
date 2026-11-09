import { Suspense } from "react";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { Calendar } from "lucide-react";
import type { Metadata } from "next";

import { AdminScopeUnavailable } from "@/components/admin-scope-unavailable";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, getRequestEventScope } from "@/lib/request-event-scope";

import { createMeeting } from "./actions";
import { MeetingForm } from "./meeting-form";
import { MeetingsDashboard, MeetingsDashboardFallback } from "./meetings-dashboard";

export const metadata: Metadata = {
  title: "Meetings | Admin",
  description: "Schedule camp meetings and view RSVPs",
};

export default async function AdminMeetingsPage() {
  // V2: admin entry-gate (was requireOrgContext).
  const { orgId, profileId, role } = await requireAdminContext();

  // ADR-132: the selected event, the year's single event, or the annual path; never the clock.
  // requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scope = await getRequestEventScope(delegatedScopeActor({ orgId, profileId, role }, true), "manage");
  if (scope.kind !== "event" && scope.kind !== "annual") {
    return (
      <div className="space-y-8">
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Calendar className="h-6 w-6 text-primary" />
          Meetings
        </h1>
        <AdminScopeUnavailable scope={scope} action="/admin/meetings" feature="meetings" />
      </div>
    );
  }
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);
  const meetingsScope = { year: scope.year, eventId: scope.kind === "event" ? scope.event.id : null };

  // Form is a sibling of the data Suspense boundary so Create Meeting can
  // flush before stats/list queries finish. A late list abort must not replace
  // the whole document with Next's global-error (PLA-1079).
  return (
    <div key={eventScopeToken(scope)} className="space-y-8">
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Calendar className="h-6 w-6 text-primary" />
          Meetings {scopeLabel}
        </h1>
        <p className="mt-1 text-base-content/60">Schedule meetings and track RSVPs</p>
      </div>

      <MeetingForm actions={{ createMeeting: createMeeting.bind(null, eventScopeToken(scope)) }} />

      <Suspense fallback={<MeetingsDashboardFallback />}>
        <MeetingsDashboard orgId={orgId} scope={meetingsScope} />
      </Suspense>
    </div>
  );
}
