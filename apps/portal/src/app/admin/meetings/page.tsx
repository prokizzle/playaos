import { Suspense } from "react";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getActiveYear } from "@playa-os/portal-data/queries/active-year";
import { Card } from "@playaos/ui-kit";
import { Calendar } from "lucide-react";
import type { Metadata } from "next";

import { createMeeting } from "./actions";
import { MeetingForm } from "./meeting-form";
import { MeetingsDashboard, MeetingsDashboardFallback } from "./meetings-dashboard";

export const metadata: Metadata = {
  title: "Meetings | Admin",
  description: "Schedule camp meetings and view RSVPs",
};

export default async function AdminMeetingsPage() {
  // V2: admin entry-gate (was requireOrgContext).
  const { orgId } = await requireAdminContext();

  // V3: derive year from camp's active year, not server clock.
  const activeYear = await getActiveYear(orgId);
  if (!activeYear) {
    return (
      <div className="space-y-8">
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Calendar className="h-6 w-6 text-primary" />
          Meetings
        </h1>
        <Card>
          <p className="text-base-content/60">No active camp year — set one in Bookkeeping to enable meetings.</p>
        </Card>
      </div>
    );
  }
  const currentYear = activeYear.year;

  // Form is a sibling of the data Suspense boundary so Create Meeting can
  // flush before stats/list queries finish. A late list abort must not replace
  // the whole document with Next's global-error (PLA-1079).
  return (
    <div className="space-y-8">
      <div>
        <h1 className="flex items-center gap-2 font-bold text-2xl">
          <Calendar className="h-6 w-6 text-primary" />
          Meetings {currentYear}
        </h1>
        <p className="mt-1 text-base-content/60">Schedule meetings and track RSVPs</p>
      </div>

      <MeetingForm actions={{ createMeeting }} />

      <Suspense fallback={<MeetingsDashboardFallback />}>
        <MeetingsDashboard orgId={orgId} year={currentYear} />
      </Suspense>
    </div>
  );
}
