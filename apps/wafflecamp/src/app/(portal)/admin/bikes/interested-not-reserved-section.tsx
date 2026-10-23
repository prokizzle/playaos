import { UserPlus } from "lucide-react";

import type { InterestedNotReserved } from "@/lib/dustjunkie/reservations";

import { type SendBookingLinkActions, SendBookingLinkButton } from "./send-booking-link-button";

interface InterestedNotReservedSectionProps {
  members: InterestedNotReserved[];
  actions: SendBookingLinkActions;
  /** True when bike-interest OR DustJunkie reservations failed to load, so "not reserved" can't be trusted. */
  dataUnavailable?: boolean;
}

const labelForType = (type: string | null): string => {
  if (type === "ebike") return "ebike";
  if (type === "pedal") return "pedal";
  return "no preference";
};

export function InterestedNotReservedSection({
  members,
  actions,
  dataUnavailable = false,
}: InterestedNotReservedSectionProps) {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <div className="flex items-center gap-2">
          <UserPlus className="h-5 w-5 text-warning" />
          <h2 className="font-semibold text-lg">Interested — No Reservation Yet</h2>
          <span className="badge badge-warning badge-sm ml-1">{members.length}</span>
        </div>
        <p className="text-base-content/60 text-sm">
          Members who said they want a bike but have no DustJunkie reservation (matched by email).
        </p>
      </div>

      <div className="card-body">
        {dataUnavailable ? (
          <div role="alert" className="alert alert-warning text-sm">
            Bike interest or DustJunkie reservations couldn't load, so who's already reserved can't be determined. Try
            refreshing.
          </div>
        ) : members.length === 0 ? (
          <p className="text-base-content/60 text-sm">Everyone who wants a bike has a reservation. Nicely done.</p>
        ) : (
          <ul className="divide-y divide-base-300">
            {members.map((m) => (
              <li key={m.userId} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="truncate font-medium">{m.name ?? "—"}</div>
                  {m.email ? (
                    <div className="truncate text-base-content/50 text-xs">{m.email}</div>
                  ) : (
                    <div className="text-warning text-xs">No email on file — can't match a reservation</div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {m.arrivalDate && (
                    <span className="text-base-content/50 text-xs">
                      {/* Midday avoids a date-only string shifting a day across timezones. */}
                      Arrives {new Date(`${m.arrivalDate}T12:00:00`).toLocaleDateString()}
                    </span>
                  )}
                  <span className="badge badge-sm">{labelForType(m.bikeTypePreference)}</span>
                  <SendBookingLinkButton member={{ userId: m.userId, email: m.email }} actions={actions} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
