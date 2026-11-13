import { redirect } from "next/navigation";

import { requireOrgContext } from "@playa-os/portal-auth/context";
import { PageHeader } from "@playaos/ui-kit";

import { MemberScopeUnavailable } from "@/components/member-scope-unavailable";
import { MEMBER_EVENT_OPTIONS } from "@/lib/request-event-context";
import { getMemberRequestEventScope } from "@/lib/request-event-scope";

const PROFILE = "/member/profile";
const SECTION = "#bike-rental";

/**
 * The bike-interest nudge email links to /member/bike-interest on the camp origin (playa-0i3qp.11.108):
 * `?eventId=` for an event nudge, `?year=` for an annual one. The portal keeps bike interest in the
 * profile's Bike Rental section, so this page routes by the request's member scope
 * (playa-0i3qp.11.124), the same scope the layout and the profile use:
 *
 * - an event: the profile for that event
 * - the configured year with no event (annual): the profile for that year, which shows the form
 * - a year with several events: the event picker
 * - a link for another camp year: the year notice
 */
export default async function BikeInterestPage() {
  const { orgId, profileId, role } = await requireOrgContext();
  const scope = await getMemberRequestEventScope({ orgId, profileId, role }, "read_member_event", MEMBER_EVENT_OPTIONS);
  if (scope.kind === "event") redirect(`${PROFILE}?eventId=${scope.event.id}${SECTION}`);
  if (scope.kind === "annual") redirect(`${PROFILE}?year=${scope.year}${SECTION}`);

  return (
    <div className="container max-w-2xl py-8">
      <PageHeader title="Bike rental" className="mb-8" />
      <MemberScopeUnavailable scope={scope} action="/member/bike-interest" />
    </div>
  );
}
