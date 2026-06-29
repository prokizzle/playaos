import Link from "next/link";

import type { PublicListing } from "@playa-os/db";

import { categoryLabel } from "@/lib/marketplace/categories";

const EXCERPT_LENGTH = 200;

export function MarketplaceListingCard({ listing, thumbnailUrl }: { listing: PublicListing; thumbnailUrl?: string }) {
  const price = listing.price != null ? `$${listing.price.toLocaleString()}` : null;
  // Card shows a short excerpt — truncate server-side so the full body isn't
  // shipped in the list payload (the full text lives on the detail page).
  const excerpt =
    listing.body.length > EXCERPT_LENGTH ? `${listing.body.slice(0, EXCERPT_LENGTH).trimEnd()}…` : listing.body;

  return (
    <Link
      href={`/marketplace/${listing.id}`}
      className="playa-card-sand flex flex-col rounded-2xl p-6 transition hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-burnt)]"
    >
      {thumbnailUrl ? (
        // Plain <img>: the signed URL expires, so it must not be cached/re-fetched
        // by next/image (defeats the anti-hotlink expiry + adds egress).
        <img
          src={thumbnailUrl}
          // Decorative: the <h3> below already names the listing, so an alt here
          // would make screen readers announce the title twice.
          alt=""
          loading="lazy"
          className="mb-4 aspect-[4/3] w-full rounded-xl object-cover"
        />
      ) : null}

      <div className="flex items-start justify-between gap-3">
        <h3 className="font-semibold text-[var(--playa-night)] text-lg">{listing.title}</h3>
        {price ? (
          <span className="shrink-0 rounded-full bg-[var(--playa-burnt)]/12 px-3 py-1 font-semibold text-[var(--playa-burnt-text)] text-sm">
            {price}
          </span>
        ) : null}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2 text-[var(--playa-night)]/60 text-xs">
        <span className="rounded-full bg-[var(--playa-night)]/8 px-2.5 py-0.5 font-medium uppercase tracking-wide">
          {categoryLabel(listing.category)}
        </span>
        {listing.location ? <span>· {listing.location}</span> : null}
      </div>

      <p className="mt-3 line-clamp-3 text-[var(--playa-night)]/70 text-sm leading-relaxed">{excerpt}</p>
    </Link>
  );
}
