import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { and, eq } from "drizzle-orm";

import { UpcomingMeetingsWidget } from "@/components/dashboard/upcoming-meetings-widget";
import type { RenderableEventScope } from "@/lib/request-event-scope";

import { withSectionBoundary } from "../lib/with-section-boundary";
import { fetchRsvpedMeetingIds, fetchUpcomingMeetingRows } from "../queries/meetings";
import { aggregateUpcomingMeetings } from "../selectors/upcoming-meetings";

export function MeetingsSection({ scope }: { scope: RenderableEventScope }) {
  return withSectionBoundary("dashboard.member.meetings", async () => {
    const { profileId, orgId } = await requireOrgContext();

    const [profile, rows, rsvpedMeetingIds] = await Promise.all([
      dbAdmin.query.profiles.findFirst({
        where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
        columns: { role: true },
      }),
      fetchUpcomingMeetingRows(orgId, scope),
      fetchRsvpedMeetingIds(profileId, orgId),
    ]);

    const isAdmin = profile?.role === "admin" || profile?.role === "super_admin";
    const upcomingMeetings = aggregateUpcomingMeetings({
      rows,
      rsvpedMeetingIds,
      isAdmin,
      now: new Date(),
    });

    return <UpcomingMeetingsWidget meetings={upcomingMeetings} />;
  });
}
