import { redirect } from "next/navigation";

import { PageHeader } from "@/components/page-header";
import { globalBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { getCurrentYearBikeInterest } from "@/lib/queries/bike-interest";
import { createClient } from "@/lib/supabase/server";

import { submitBikeInterest } from "./actions";
import { BikeInterestForm, type BikeInterestFormActions } from "./bike-interest-form";
import { parseBikeInterestScope } from "./scope";

interface MemberBikeInterestPageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function MemberBikeInterestPage({ searchParams }: MemberBikeInterestPageProps = {}) {
  // The nudge email links with the scope it was sent for (ADR-132); read and save that scope.
  const scope = parseBikeInterestScope((await searchParams) ?? {});
  const initial = await (async () => {
    if (globalBackend() === "playaos") {
      const { domains, member } = await requirePlayaosMember();
      if ("eventId" in scope) {
        const { campYear } = await domains.members.getSelfProfileDetails(scope.year, scope.eventId);
        return campYear
          ? { wants_bike_rental: campYear.wantsBikeRental, bike_type_preference: campYear.bikeTypePreference }
          : null;
      }
      const year = "year" in scope ? scope.year : await domains.importantDates.getActiveYear();
      const profile = await domains.members.getSelfProfile(member.id, year);
      return profile
        ? {
            wants_bike_rental: profile.wants_bike_rental ?? null,
            bike_type_preference: profile.bike_type_preference ?? null,
          }
        : null;
    }
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) redirect("/login?redirect=/member/bike-interest");
    return getCurrentYearBikeInterest(supabase, user.id, new Date().getFullYear()).catch(() => null);
  })();

  return (
    <div className="space-y-6">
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
}
