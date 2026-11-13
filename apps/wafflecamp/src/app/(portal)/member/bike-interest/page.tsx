import { redirect } from "next/navigation";

import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";
import { PageHeader } from "@/components/page-header";
import { type EventSelectionScope, formatEventRef } from "@/lib/playaos/event-selection";
import { globalBackend } from "@/lib/playaos/flag";
import { loadInSelectedScope } from "@/lib/playaos/member-page-scope";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { getCurrentYearBikeInterest } from "@/lib/queries/bike-interest";
import { createClient } from "@/lib/supabase/server";

import { submitBikeInterest } from "./actions";
import { BikeInterestForm, type BikeInterestFormActions } from "./bike-interest-form";
import { type BikeInterestScope, isEventBikeScope, isYearBikeScope, parseBikeInterestScope } from "./scope";

interface MemberBikeInterestPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function MemberBikeInterestPage({ searchParams }: MemberBikeInterestPageProps = {}) {
  // The nudge email links with the scope it was sent for (ADR-132); read and save that scope.
  const read = await loadBikeInterest((await searchParams) ?? {});
  if (read === "pick") return <ScopeReloadNotice />;
  const { scope, initial, shellScope } = read;

  // Keyed on the scope it reads and saves, as ShellScopeMatch keys its children: a link to another
  // scope remounts the form with that scope's answers, never A's typed ones under B's save (r4560677942).
  const page = (
    <div key={bikeInterestScopeKey(scope)} className="space-y-6">
      <PageHeader
        title="Bike Interest"
        subtitle="Let us know if you'll want a camp bike at the burn. You can change your answer anytime."
      />
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <BikeInterestForm
            initial={initial}
            scope={scope}
            actions={{ submitBikeInterest } satisfies BikeInterestFormActions}
          />
        </div>
      </div>
    </div>
  );
  // Read under the request's selection, so the layout kept from before a soft navigation may be for
  // another scope: never show the form under its gates, reload both instead (#2509 review).
  return shellScope ? <ShellScopeMatch scope={shellScope.value}>{page}</ShellScopeMatch> : page;
}

function bikeInterestScopeKey(scope: BikeInterestScope): string {
  if (isEventBikeScope(scope)) return formatEventRef(scope);
  return isYearBikeScope(scope) ? `year:${scope.year}` : "active-year";
}

type BikeInterestInitial = { wants_bike_rental: boolean | null; bike_type_preference: string | null } | null;

interface BikeInterestRead {
  scope: BikeInterestScope;
  initial: BikeInterestInitial;
  /** Set only when the shell's selection decided the scope, so the page checks it against the shell's. */
  shellScope?: { value: EventSelectionScope | undefined };
}

/**
 * The link's scope; without one, the member shell's selected event (playa-0i3qp.11.109), read through
 * the shell's own loader so a remembered pair the API refuses falls back to the default scope as the
 * layout does, never to the error page (#2509 review, r4560472283).
 */
async function loadBikeInterest(
  params: Record<string, string | string[] | undefined>,
): Promise<BikeInterestRead | "pick"> {
  const linked = parseBikeInterestScope(params);
  if (globalBackend() !== "playaos") return { scope: linked, initial: await readLegacyBikeInterest() };
  const { domains, member } = await requirePlayaosMember();
  if (params.eventId !== undefined || params.year !== undefined) {
    return { scope: linked, initial: await readBikeInterest(domains, member.id, linked) };
  }
  const loaded = await loadInSelectedScope(domains, async (selected) => {
    const scope: BikeInterestScope = selected ?? linked;
    return { scope, initial: await readBikeInterest(domains, member.id, scope) };
  });
  if (loaded.kind === "pick") return "pick";
  return { ...loaded.value, shellScope: { value: loaded.scope } };
}

type MemberDomains = Awaited<ReturnType<typeof requirePlayaosMember>>["domains"];

async function readBikeInterest(
  domains: MemberDomains,
  memberId: string,
  scope: BikeInterestScope,
): Promise<BikeInterestInitial> {
  if ("eventId" in scope) {
    const { campYear } = await domains.members.getSelfProfileDetails(scope.year, scope.eventId);
    return campYear
      ? { wants_bike_rental: campYear.wantsBikeRental, bike_type_preference: campYear.bikeTypePreference }
      : null;
  }
  const year = "year" in scope ? scope.year : await domains.importantDates.getActiveYear();
  const profile = await domains.members.getSelfProfile(memberId, year);
  return profile
    ? {
        wants_bike_rental: profile.wants_bike_rental ?? null,
        bike_type_preference: profile.bike_type_preference ?? null,
      }
    : null;
}

async function readLegacyBikeInterest(): Promise<BikeInterestInitial> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?redirect=/member/bike-interest");
  return getCurrentYearBikeInterest(supabase, user.id, new Date().getFullYear()).catch(() => null);
}
