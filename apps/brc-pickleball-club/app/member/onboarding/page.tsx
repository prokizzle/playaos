import { redirect } from "next/navigation";
import { getMemberSession } from "@/lib/playaos/session";
import { readMemberOnboarding, renderedScope } from "@/lib/playaos/member-onboarding";
import { MemberPreparation } from "./_components/MemberPreparation";
import { EventPicker } from "../_components/EventPicker";
import { RememberLinkSelection } from "../_components/RememberLinkSelection";
import { getEventSelection } from "@/lib/playaos/event-selection-server";
import { hrefWithLinkSelection } from "@/lib/playaos/event-selection";
import { loadForEventSelection } from "@/lib/playaos/member-shell-scope";

export const dynamic = "force-dynamic";

export default async function MemberOnboardingPage() {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member/onboarding");
  // The selected event's gates (playa-0i3qp.11.109); a year with several events asks for one.
  const selection = await getEventSelection();
  const loaded = await loadForEventSelection(
    selection,
    (scope) => readMemberOnboarding(ctx, scope),
    () => ctx.client.events.list({ status: "published" }),
  );
  if (loaded.kind === "pick")
    return (
      <section className="mx-auto max-w-4xl px-2 py-8">
        <EventPicker events={loaded.events} year={loaded.year} />
      </section>
    );
  const snapshot = loaded.value;
  return (
    <>
      {/* The read under the link's event succeeded: only now is it remembered (#2509 review), and only
          for a member who participates in it. The bootstrap answers 200 with `campYear` null for an
          event the member is not in; that link shows the event for this visit only. */}
      {snapshot.campYear && <RememberLinkSelection selection={selection} />}
      <MemberPreparation
        snapshot={snapshot}
        subjectKey={`${ctx.claims.orgId}:${ctx.claims.profileId}:${snapshot.year}:${snapshot.eventId ?? "annual"}`}
        scope={renderedScope(snapshot)}
        homeHref={hrefWithLinkSelection("/member", selection)}
      />
    </>
  );
}
