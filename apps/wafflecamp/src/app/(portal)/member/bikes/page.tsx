import { getDustjunkieCatalog } from "@/lib/dustjunkie/bikes";
import { findMemberReservations, getCampReservations } from "@/lib/dustjunkie/reservations";
import { DUSTJUNKIE_WAIVER_CHECKBOXES, DUSTJUNKIE_WAIVER_TEXT } from "@/lib/dustjunkie/waiver";
import { logError } from "@/lib/errors/logger";
import { resolveBackend } from "@/lib/playaos/flag";
import { requirePlayaosMember } from "@/lib/playaos/request";
import { getProfileById, PROFILE_FIELDS } from "@/lib/queries/profiles";
import { createClient } from "@/lib/supabase/server";

import { createMyBikeReservation } from "./actions";
import type { BookBikeActions } from "./book-bike-button";
import { DustjunkieCatalogSection } from "./dustjunkie-catalog-section";
import { MyBikeReservation } from "./my-bike-reservation";

async function loadBikePage() {
  if (resolveBackend("bikes") === "playaos") {
    const { domains, member } = await requirePlayaosMember();
    const [firstName, ...last] = (member.name ?? "").trim().split(/\s+/).filter(Boolean);
    const data = await domains.memberBikes.getVendorPage(member.id);
    if (data.disabled) return { disabled: true as const };
    return {
      disabled: false as const,
      memberName: { firstName: firstName || null, lastName: last.join(" ") || null },
      myReservations: data.reservations,
      reservationsResult: { error: data.reservationsError },
      catalogResult: { catalog: data.catalog, error: data.catalogError },
      waiverText: data.waiver.text,
      waiverCheckboxes: data.waiver.checkboxes,
    };
  }
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const { data: profile } = await getProfileById(supabase, user.id, PROFILE_FIELDS.forEmail);
  const memberEmail = profile?.email ?? user.email ?? null;
  // Fall back to the combined `name` when structured first/last are empty, so a
  // member with a populated name isn't forced to re-enter it in the booking modal.
  const [nameFirst, ...nameRest] = (profile?.name ?? "").trim().split(/\s+/).filter(Boolean);
  const memberName = {
    firstName: profile?.first_name?.trim() || nameFirst || null,
    lastName: profile?.last_name?.trim() || (nameRest.length > 0 ? nameRest.join(" ") : null),
  };

  // Bikes are booked through DustJunkie. Fetch the catalog + this member's
  // reservation in parallel, degrading gracefully if the vendor is unreachable.
  const [reservationsResult, catalogResult] = await Promise.all([
    getCampReservations().then(
      (reservations) => ({ reservations, error: false }),
      (err) => {
        logError(err, { action: "MemberBikesPage.getCampReservations" });
        return { reservations: [], error: true };
      },
    ),
    getDustjunkieCatalog().then(
      (catalog) => ({ catalog, error: false }),
      (err) => {
        logError(err, { action: "MemberBikesPage.getDustjunkieCatalog" });
        return { catalog: [], error: true };
      },
    ),
  ]);

  const myReservations = findMemberReservations(reservationsResult.reservations, memberEmail);

  return {
    disabled: false as const,
    memberName,
    myReservations,
    reservationsResult,
    catalogResult,
    waiverText: DUSTJUNKIE_WAIVER_TEXT,
    waiverCheckboxes: DUSTJUNKIE_WAIVER_CHECKBOXES,
  };
}

export default async function MemberBikesPage() {
  const data = await loadBikePage();
  if (!data) return <div>Please log in to access bike rentals.</div>;
  if (data.disabled) {
    return (
      <div className="space-y-6">
        <h1 className="font-bold text-2xl">Bike Rentals</h1>
        <p>Bike rentals aren’t enabled for this camp.</p>
      </div>
    );
  }
  const { memberName, myReservations, reservationsResult, catalogResult, waiverText, waiverCheckboxes } = data;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">Bike Rentals</h1>
        <p className="text-base-content/60">Rent a bike for getting around Black Rock City</p>
      </div>

      <MyBikeReservation reservations={myReservations} loadError={reservationsResult.error} />

      <DustjunkieCatalogSection
        catalog={catalogResult.catalog}
        member={memberName}
        actions={{ createMyBikeReservation } satisfies BookBikeActions}
        waiverText={waiverText}
        waiverCheckboxes={waiverCheckboxes}
        loadError={catalogResult.error}
      />

      <div className="card bg-base-200">
        <div className="card-body">
          <h3 className="font-semibold">How Bike Rentals Work</h3>
          <ol className="list-inside list-decimal space-y-2 text-base-content/60 text-sm">
            <li>Pick a bike above and tap "Request this bike"</li>
            <li>Accept the rental agreement and submit your reservation request</li>
            <li>
              DustJunkie reviews it, then emails you to confirm availability and collect your rental + refundable
              deposit
            </li>
            <li>Your reservation status shows up here once it's confirmed</li>
            <li>Pick up your bike on playa and return it before departure to get your deposit back</li>
          </ol>
          <p className="mt-4 text-base-content/60 text-sm">
            <strong>Note:</strong> Deposits are refundable if the bike is returned in good condition. Damage or loss may
            result in deposit forfeiture.
          </p>
        </div>
      </div>
    </div>
  );
}
