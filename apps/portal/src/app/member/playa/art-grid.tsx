"use client";

import { useState } from "react";

import Image from "next/image";

import { Button } from "@playaos/ui-kit";
import { ExternalLink, MapPin, Palette, Search, User } from "lucide-react";

import type { BmArt } from "./actions";
import { usableArt } from "./playa-rows";

interface ArtGridProps {
  art: BmArt[];
}

export function ArtGrid({ art }: ArtGridProps) {
  const [search, setSearch] = useState("");

  const completeArt = usableArt(art);

  // Filter art
  const filteredArt = completeArt.filter((piece) => {
    if (!search) return true;
    const searchLower = search.toLowerCase();
    return (
      piece.name.toLowerCase().includes(searchLower) ||
      piece.artist?.toLowerCase().includes(searchLower) ||
      piece.description?.toLowerCase().includes(searchLower)
    );
  });

  // Sort by name
  const sortedArt = [...filteredArt].sort((a, b) => a.name.localeCompare(b.name));

  if (completeArt.length === 0) {
    return (
      <div className="py-8 text-center text-base-content/60">
        <Palette className="mx-auto mb-2 h-12 w-12 opacity-50" />
        <p>No art installations available yet.</p>
        <p className="text-sm">Art listings typically become available closer to the event.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Search */}
      <div className="flex flex-wrap gap-4">
        <div className="form-control">
          <div className="input-group">
            <span>
              <Search className="h-4 w-4" />
            </span>
            <input
              type="text"
              placeholder="Search art..."
              className="input input-bordered input-sm"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>
        <div className="self-center text-base-content/60 text-sm">{sortedArt.length} installations</div>
      </div>

      {/* Art Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        {sortedArt.slice(0, 60).map((piece) => {
          const thumbnailUrl = piece.images?.[0]?.thumbnail_url ?? null;
          return (
            <div key={piece.uid} className="card bg-base-100 shadow">
              {/* Image */}
              {thumbnailUrl ? (
                <figure className="relative h-48 overflow-hidden">
                  <Image src={thumbnailUrl} alt={piece.name} fill className="object-cover" unoptimized />
                </figure>
              ) : (
                <figure className="flex h-48 items-center justify-center bg-base-200">
                  <Palette className="h-16 w-16 text-base-content/60 opacity-30" />
                </figure>
              )}

              <div className="card-body p-4">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="line-clamp-1 font-semibold">{piece.name}</h3>
                  {piece.url && (
                    <Button asChild variant="ghost" size="xs">
                      <a href={piece.url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </Button>
                  )}
                </div>

                {piece.artist && (
                  <div className="flex items-center gap-1 text-base-content/60 text-sm">
                    <User className="h-3 w-3" />
                    {piece.artist}
                  </div>
                )}

                {piece.locationString && (
                  <div className="flex items-center gap-1 text-base-content/60 text-sm">
                    <MapPin className="h-3 w-3" />
                    {piece.locationString}
                  </div>
                )}

                {piece.description && (
                  <p className="mt-2 line-clamp-3 text-base-content/60 text-sm">{piece.description}</p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {sortedArt.length > 60 && (
        <p className="text-center text-base-content/60 text-sm">
          Showing first 60 of {sortedArt.length} art installations
        </p>
      )}
    </div>
  );
}
