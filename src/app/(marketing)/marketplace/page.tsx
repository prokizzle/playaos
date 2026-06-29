import Link from "next/link";

import { listPublicListings } from "@playa-os/db";
import { createPublicMarketplaceClient } from "@playaos/api-client";

import { MarketplaceListingCard } from "@/components/marketing/marketplace/listing-card";
import { marketingMetadata } from "@/lib/marketing/metadata";
import { isMarketplaceCategory, MARKETPLACE_CATEGORIES } from "@/lib/marketplace/categories";

const MAX_QUERY_LENGTH = 100;

/**
 * Batch-fetch signed thumbnail URLs (first image per listing) from the public API,
 * which holds the service role + signs them. Best-effort — cards render without a
 * thumbnail if the API URL is unset or the call fails/stalls.
 */
async function loadThumbnails(ids: string[]): Promise<Record<string, string>> {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!baseUrl || ids.length === 0) return {};
  try {
    const client = createPublicMarketplaceClient({ baseUrl, getToken: () => null });
    const { thumbnails } = await client.listThumbnails(ids, AbortSignal.timeout(2000));
    return thumbnails;
  } catch {
    return {};
  }
}

export const metadata = marketingMetadata(
  "Marketplace",
  "Browse the Burning Man community marketplace — gear for sale, free finds, rides, housing, gigs, and more from camps and burners.",
);

// Listings are live data + filtered by search params; never statically cached.
export const dynamic = "force-dynamic";

const LISTING_LIMIT = 60;

function buildHref(params: { category?: string; q?: string }): string {
  const sp = new URLSearchParams();
  if (params.category) sp.set("category", params.category);
  if (params.q) sp.set("q", params.q);
  const qs = sp.toString();
  return qs ? `/marketplace?${qs}` : "/marketplace";
}

export default async function MarketplacePage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string | string[]; q?: string | string[] }>;
}) {
  const sp = await searchParams;
  // Next supplies string[] when a key repeats (?q=a&q=b) — take the first value.
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  // Ignore unknown categories; trim + length-cap the query so a malformed/hostile
  // URL can't pin an invalid filter or trigger needlessly expensive FTS.
  const rawCategory = first(sp.category);
  const category = isMarketplaceCategory(rawCategory) ? rawCategory : undefined;
  const q = first(sp.q)?.trim().slice(0, MAX_QUERY_LENGTH) || undefined;
  const listings = await listPublicListings({ category, query: q, limit: LISTING_LIMIT });
  const thumbnails = await loadThumbnails(listings.map((l) => l.id));

  return (
    <>
      <section className="playa-band-night px-4 py-16 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-3xl text-center">
          <p className="font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-[0.2em]">
            Community marketplace
          </p>
          <h1 className="playa-display mt-4 font-semibold text-4xl text-[var(--playa-alkali)] sm:text-5xl">
            Playa Marketplace
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-[var(--playa-alkali)]/75 text-lg">
            Gear, rides, housing, gigs, and free finds from the Burning Man community.
          </p>

          <form action="/marketplace" method="get" className="mx-auto mt-8 flex max-w-xl gap-2">
            {category ? <input type="hidden" name="category" value={category} /> : null}
            <input
              type="search"
              name="q"
              defaultValue={q ?? ""}
              maxLength={MAX_QUERY_LENGTH}
              placeholder="Search listings…"
              aria-label="Search listings"
              className="flex-1 rounded-full border border-[var(--playa-alkali)]/20 bg-[var(--playa-alkali)]/5 px-5 py-2.5 text-[var(--playa-alkali)] placeholder:text-[var(--playa-alkali)]/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-ember)]"
            />
            <button
              type="submit"
              className="rounded-full bg-[var(--playa-ember)] px-6 py-2.5 font-semibold text-[var(--playa-night-deep)] transition hover:opacity-90"
            >
              Search
            </button>
          </form>

          <Link
            href="/marketplace/new"
            className="mt-5 inline-block text-[var(--playa-alkali)]/70 text-sm underline-offset-4 transition hover:text-[var(--playa-alkali)] hover:underline"
          >
            + Post a listing
          </Link>
        </div>
      </section>

      <section className="playa-band-sand px-4 py-16 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-6xl">
          <nav aria-label="Categories" className="flex flex-wrap justify-center gap-2">
            <Link
              href={buildHref({ q })}
              prefetch={false}
              aria-current={category ? undefined : "page"}
              className={`rounded-full px-4 py-1.5 font-medium text-sm transition ${
                category
                  ? "bg-[var(--playa-night)]/8 text-[var(--playa-night)]/70 hover:bg-[var(--playa-night)]/12"
                  : "bg-[var(--playa-burnt)] text-[var(--playa-sand)]"
              }`}
            >
              All
            </Link>
            {MARKETPLACE_CATEGORIES.map((c) => (
              <Link
                key={c.value}
                href={buildHref({ category: c.value, q })}
                prefetch={false}
                aria-current={category === c.value ? "page" : undefined}
                className={`rounded-full px-4 py-1.5 font-medium text-sm transition ${
                  category === c.value
                    ? "bg-[var(--playa-burnt)] text-[var(--playa-sand)]"
                    : "bg-[var(--playa-night)]/8 text-[var(--playa-night)]/70 hover:bg-[var(--playa-night)]/12"
                }`}
              >
                {c.label}
              </Link>
            ))}
          </nav>

          {listings.length ? (
            <div className="mt-12 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {listings.map((listing) => (
                <MarketplaceListingCard key={listing.id} listing={listing} thumbnailUrl={thumbnails[listing.id]} />
              ))}
            </div>
          ) : (
            <p className="mt-16 text-center text-[var(--playa-night)]/60 text-lg">
              No listings{q ? ` for “${q}”` : ""} yet. Check back soon.
            </p>
          )}
        </div>
      </section>
    </>
  );
}
