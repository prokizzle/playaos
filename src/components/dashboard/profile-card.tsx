import Link from "next/link";

import { Button } from "@playaos/ui-kit";
import { Flame, MapPin, Pencil } from "lucide-react";

import { Avatar } from "@/components/ui/avatar";

interface ProfileCardProps {
  name: string | null;
  firstName: string;
  playaName?: string | null;
  homeCity?: string | null;
  bio?: string | null;
  yearsAttended?: number[] | null;
  photoUrl?: string | null;
  gravatarUrl?: string | null;
}

export function ProfileCard({
  name,
  firstName,
  playaName,
  homeCity,
  bio,
  yearsAttended,
  photoUrl,
  gravatarUrl,
}: ProfileCardProps) {
  const displayName = playaName || firstName;
  const sortedYears = [...(yearsAttended ?? [])].sort((a, b) => b - a);
  const burnCount = sortedYears.length;

  return (
    <div className="card bg-base-100 shadow-sm">
      <div className="card-body">
        <div className="flex items-start gap-3">
          {/* Avatar */}
          <Avatar name={displayName} photoUrl={photoUrl} gravatarUrl={gravatarUrl} size="md" />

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
          <Button asChild variant="ghost" size="xs" className="btn-square">
            <Link href="/member/profile">
              <Pencil className="h-3 w-3" />
            </Link>
          </Button>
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
