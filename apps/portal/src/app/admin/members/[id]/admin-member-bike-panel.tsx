import type { ReactNode } from "react";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { readMemberBikeInterest } from "@playa-os/portal-data/participation/member-bike-interest";
import { ForbiddenError } from "@playa-os/portal-infra/errors";

import { EventRequiredNotice } from "@/components/event-required-notice";
import { delegatedScopeActor } from "@/lib/delegated-event-scope";
import { eventScopeToken, type RequestEventScope, resolveRenderedEventScope } from "@/lib/request-event-scope";

import { setBikeInterest } from "../actions";
import { BikeInterestToggle } from "./bike-interest-toggle";

interface AdminMemberBikePanelProps {
  memberId: string;
  /** The scope the member page rendered (#2352 review): the panel never reads the request's selection. */
  scope: RequestEventScope;
}

/** bike_type_preference is a plain text column — sanitize to the allowed union at read time
 * rather than casting, since an unexpected stored value would otherwise pass through unnoticed. */
function toBikeType(value: unknown): "ebike" | "pedal" | null {
  return value === "ebike" || value === "pedal" ? value : null;
}

function PanelCard({ children }: { children: ReactNode }) {
  return (
    <div className="card mb-8 bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">Bike Rental</h2>
        {children}
      </div>
    </div>
  );
}

/** A scope the panel cannot read or write: choose an event, set a year, or the event is gone. */
function UnrenderableScope({
  memberId,
  scope,
}: {
  memberId: string;
  scope: Exclude<RequestEventScope, { kind: "event" | "annual" }>;
}) {
  if (scope.kind === "event_required") {
    return (
      <PanelCard>
        <EventRequiredNotice year={scope.year} candidates={scope.candidates} action={`/admin/members/${memberId}`} />
      </PanelCard>
    );
  }
  const message =
    scope.kind === "event_not_found"
      ? "The selected event is not available, so bike rental interest cannot be shown."
      : scope.reason === "undated_event"
        ? "This event has no dates or camp year — set its dates to manage bike rental interest."
        : "No active camp year — set one in Bookkeeping to manage bike rental interest.";
  return (
    <PanelCard>
      <p className="text-base-content/60 text-sm">{message}</p>
    </PanelCard>
  );
}

/**
 * Bike rental interest for the scope the page renders (ADR-132): the page's resolved scope, never
 * the request's selection or the clock. The event path reads the member's
 * participation in that event (with the main-event annual fallback in readMemberBikeInterest); the
 * annual path reads member_camp_years for that year. Both read directly rather than through
 * getProfileById/ProfileForm — see PLA-1133, which tracks a mismatch between that path's
 * camelCase/snake_case field names that leaves year-scoped fields (this one included) blank there.
 */
export async function AdminMemberBikePanel({ memberId, scope: pageScope }: AdminMemberBikePanelProps) {
  if (pageScope.kind !== "event" && pageScope.kind !== "annual") {
    return <UnrenderableScope memberId={memberId} scope={pageScope} />;
  }
  const { orgId, profileId, role } = await requireAdminContext();
  // gate: requireAdminContext() above admitted the caller, delegates included: that is the gate result.
  const scopeActor = delegatedScopeActor({ orgId, profileId, role }, true);
  // The page's scope, re-authorized for this panel's actor (read: an archived event still shows).
  const scope = await resolveRenderedEventScope(scopeActor, eventScopeToken(pageScope), "manage", {
    access: "read",
  }).catch((error: unknown) => {
    if (error instanceof ForbiddenError) return null;
    throw error;
  });
  if (!scope) return <UnrenderableScope memberId={memberId} scope={{ kind: "event_not_found" }} />;

  const eventId = scope.kind === "event" ? scope.event.id : null;
  const interest = await readMemberBikeInterest(orgId, { eventId, year: scope.year }, memberId);
  const scopeLabel = scope.kind === "event" ? scope.event.name : String(scope.year);

  if (!interest.participating) {
    return (
      <PanelCard>
        <p className="text-base-content/60 text-sm">{`Not participating in ${scopeLabel}.`}</p>
      </PanelCard>
    );
  }

  // The rendered scope travels with every save so the action writes exactly this scope.
  const token = eventScopeToken(scope);
  return (
    <PanelCard>
      <p className="text-base-content/60 text-sm">{`For ${scopeLabel}`}</p>
      <BikeInterestToggle
        key={token}
        memberId={memberId}
        wantsBikeRental={interest.wantsBikeRental ?? false}
        bikeTypePreference={toBikeType(interest.bikeTypePreference)}
        action={setBikeInterest.bind(null, token)}
      />
    </PanelCard>
  );
}
