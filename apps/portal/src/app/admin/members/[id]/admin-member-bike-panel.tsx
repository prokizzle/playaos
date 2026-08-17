import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";
import { getCampYear } from "@playa-os/portal-data/queries/camp-years";

import { setBikeInterest } from "../actions";
import { BikeInterestToggle } from "./bike-interest-toggle";

interface AdminMemberBikePanelProps {
  memberId: string;
  orgId: string;
}

/** bike_type_preference is a plain text column — sanitize to the allowed union at read time
 * rather than casting, since an unexpected stored value would otherwise pass through unnoticed. */
function toBikeType(value: unknown): "ebike" | "pedal" | null {
  return value === "ebike" || value === "pedal" ? value : null;
}

/**
 * Bike rental interest for the active camp year. Reads directly from
 * member_camp_years rather than through getProfileById/ProfileForm — see
 * PLA-1133, which tracks a mismatch between that path's camelCase/snake_case
 * field names that leaves year-scoped fields (this one included) blank there.
 */
export async function AdminMemberBikePanel({ memberId, orgId }: AdminMemberBikePanelProps) {
  const year = await getActiveCampYear(orgId);
  const campYear = await getCampYear(memberId, year, orgId);

  return (
    <div className="card mb-8 bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title">Bike Rental</h2>
        <BikeInterestToggle
          memberId={memberId}
          wantsBikeRental={campYear?.wantsBikeRental ?? false}
          bikeTypePreference={toBikeType(campYear?.bikeTypePreference)}
          action={setBikeInterest}
        />
      </div>
    </div>
  );
}
