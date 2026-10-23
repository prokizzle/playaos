import Image from "next/image";

import { Moon, Sun, Users } from "lucide-react";

import type { SummerCampAttendee } from "./types";

interface AttendeeListProps {
  attendees: SummerCampAttendee[];
}

export function AttendeeList({ attendees }: AttendeeListProps) {
  if (attendees.length === 0) return null;

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <h2 className="card-title flex items-center gap-2">
          <Users className="h-5 w-5" />
          Who's Going ({attendees.length})
        </h2>

        <div className="grid gap-3 sm:grid-cols-2">
          {attendees.map((a) => {
            const nights = a.nights_attending ?? [];
            const nightLabels = nights.map((n) =>
              new Date(`${n}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }),
            );

            return (
              <div key={a.user_id} className="flex items-center gap-3 rounded-lg bg-base-200 p-3">
                <div className="avatar placeholder">
                  <div className="relative h-10 w-10 rounded-full bg-neutral text-neutral-content">
                    {a.profile.profile_photo_path ? (
                      <Image
                        src={a.profile.profile_photo_path}
                        alt={a.profile.name ?? ""}
                        fill
                        className="rounded-full object-cover"
                      />
                    ) : (
                      <span>{(a.profile.name ?? "?").charAt(0).toUpperCase()}</span>
                    )}
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-sm">{a.profile.name}</p>
                  {a.profile.playa_name && (
                    <p className="truncate text-base-content/50 text-xs">{a.profile.playa_name}</p>
                  )}
                  <div className="mt-1 flex items-center gap-1 text-base-content/50 text-xs">
                    {a.is_day_trip_only ? (
                      <span className="flex items-center gap-0.5">
                        <Sun className="h-3 w-3" /> Day trip
                      </span>
                    ) : nights.length > 0 ? (
                      <span className="flex items-center gap-0.5">
                        <Moon className="h-3 w-3" /> {nightLabels.join(", ")}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
