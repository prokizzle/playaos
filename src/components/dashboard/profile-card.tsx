import Image from "next/image";
import Link from "next/link";

import { Flame, MapPin, Pencil } from "lucide-react";

interface ProfileCardProps {
  name: string | null;
  firstName: string;
  playaName?: string | null;
  homeCity?: string | null;
  bio?: string | null;
  yearsAttended?: number[] | null;
  photoUrl?: string | null;
}

export function ProfileCard({ name, firstName, playaName, homeCity, bio, yearsAttended, photoUrl }: ProfileCardProps) {
  const displayName = playaName || firstName;
  const sortedYears = yearsAttended?.sort((a, b) => b - a) || [];
  const burnCount = sortedYears.length;

  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body">
        <div className="flex items-start gap-3">
          {/* Avatar */}
          <div className="avatar">
            <div className="w-12 rounded-full bg-base-200">
              {photoUrl ? (
                <Image src={photoUrl} alt={displayName} width={48} height={48} className="rounded-full object-cover" />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-primary to-secondary font-bold text-primary-content text-xl">
                  {displayName.charAt(0).toUpperCase()}
                </div>
              )}
            </div>
          </div>

          {/* Info */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="truncate font-bold">{displayName}</h3>
              {burnCount > 0 && (
                <div className="badge badge-warning badge-sm gap-1">
                  <Flame className="h-3 w-3" />
                  {burnCount}
                </div>
              )}
            </div>
            {playaName ? (
              <p className="text-base-content/60 text-xs">{name}</p>
            ) : (
              <p className="text-base-content/40 text-xs italic">No playa name yet</p>
            )}
          </div>

          {/* Edit button */}
          <Link href="/member/profile" className="btn btn-ghost btn-xs btn-square">
            <Pencil className="h-3 w-3" />
          </Link>
        </div>

        {/* Location */}
        <div className="flex items-center gap-1 text-xs">
          <MapPin className="h-3 w-3 text-base-content/60" />
          {homeCity ? (
            <span className="text-base-content/80">{homeCity}</span>
          ) : (
            <span className="text-base-content/40 italic">No city yet</span>
          )}
        </div>

        {/* Bio */}
        {bio ? (
          <p className="line-clamp-2 text-xs">{bio}</p>
        ) : (
          <p className="text-base-content/40 text-xs italic">No bio yet</p>
        )}

        {/* Years attended */}
        {sortedYears.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {sortedYears.slice(0, 4).map((year) => (
              <span key={year} className="badge badge-outline badge-xs">
                {year}
              </span>
            ))}
            {sortedYears.length > 4 && <span className="badge badge-ghost badge-xs">+{sortedYears.length - 4}</span>}
          </div>
        ) : (
          <p className="text-base-content/40 text-xs italic">No burns yet</p>
        )}
      </div>
    </div>
  );
}
