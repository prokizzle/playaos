import { redirectWithinMember } from "@/lib/member-redirect";

/**
 * Member root: redirects to the member dashboard. A link's event selection rides along
 * (playa-0i3qp.11.124): the member shell remembers a selection only after it rendered, so a
 * redirect that dropped `?eventId=`/`?year=` would lose it. Only a parsed selection is carried
 * (one event, one year, or a clear); everything else is dropped.
 */
export default async function MemberHome() {
  await redirectWithinMember("/member/dashboard");
}
