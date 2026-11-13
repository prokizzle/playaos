import { redirect } from "next/navigation";
import type { EventSummary } from "@playaos/api-client";
import { MemberDashboard, MemberDuesSummary } from "@playaos/ui-kit";
import { getMemberSession } from "@/lib/playaos/session";
import { readMemberHome, projectDashboardGates } from "@/lib/playaos/member-dashboard";
import { PayDuesButton } from "./_components/PayDuesButton";
import { EventPicker } from "./_components/EventPicker";
import { RememberLinkSelection } from "./_components/RememberLinkSelection";
import { getEventSelection } from "@/lib/playaos/event-selection-server";
import { hrefWithLinkSelection } from "@/lib/playaos/event-selection";
import { loadForEventSelection } from "@/lib/playaos/member-shell-scope";

export const dynamic = "force-dynamic";
export default async function MemberHomePage() {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member");
  // The selected event's home (playa-0i3qp.11.109); a year with several events asks for one.
  const selection = await getEventSelection();
  const loaded = await loadForEventSelection(
    selection,
    (scope) => readMemberHome(ctx, scope),
    () => ctx.client.events.list({ status: "published" }),
  );
  if (loaded.kind === "pick") return <EventPickerSection events={loaded.events} year={loaded.year} />;
  const home = loaded.value;
  const preparation = home.bootstrap ? projectDashboardGates(home.bootstrap) : null;
  return (
    <section className="mx-auto max-w-4xl space-y-8 px-2 py-8">
      {/* Remember the link's event only when every read under it succeeded (#2509, #2510 review): this
          page also renders when a read failed with a status other than 404/409, which must not store
          a pair that later preparation visits would read and fail on. The bootstrap also answers 200
          for an event the member is not in, with `campYear` null: that link shows the event for this
          visit only, so the member's bare visits stay on the default scope. */}
      {home.dashboard && home.bootstrap?.campYear && <RememberLinkSelection selection={selection} />}
      <MemberDashboard
        data={home.dashboard}
        copy={{ welcome: "Welcome to BRC", subtitle: "Your club status and camp preparation" }}
        links={{ profile: "/member/profile", documents: "/member/documents", shifts: "/member/shifts" }}
        gettingStarted={preparation ? { title: "Camp preparation", items: preparation.items } : undefined}
        nextAction={
          preparation?.next ? (
            <div className="alert alert-info">
              {preparation.next.href ? (
                <a href={preparation.next.href} className="link">
                  Next: {preparation.next.label}
                </a>
              ) : (
                <p>Next: {preparation.next.label}</p>
              )}
            </div>
          ) : undefined
        }
        retry={
          // Retry the link's event, not the remembered one the cookie may still hold (#2510 review).
          <a href={hrefWithLinkSelection("/member", selection)} className="btn btn-outline">
            Reload dashboard
          </a>
        }
      />
      {!home.bootstrap && <p role="status">Camp preparation status is unavailable. Please reload this page.</p>}
      <MemberDuesSummary
        data={home.dues?.data ?? null}
        title="Dues"
        unavailableMessage="Dues are temporarily unavailable. Please reload this page or contact your camp organizers."
        footer={
          home.dues && home.dues.payableAmount !== null && home.dues.payableAmount > 0 ? (
            <PayDuesButton
              amount={home.dues.payableAmount}
              ownerKey={`${ctx.claims.orgId}:${ctx.claims.profileId}:${home.year}`}
            />
          ) : undefined
        }
      />
      <a href="/member/dues" className="link">
        View dues and payment history
      </a>
    </section>
  );
}

function EventPickerSection({ events, year }: { events: EventSummary[] | "unavailable"; year?: number }) {
  return (
    <section className="mx-auto max-w-4xl px-2 py-8">
      <EventPicker events={events} year={year} />
    </section>
  );
}
