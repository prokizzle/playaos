import Link from "next/link";
import { notFound } from "next/navigation";

import { getPublicListingById } from "@playa-os/db";
import { createPublicMarketplaceClient, type ListingImage } from "@playaos/api-client";

import { ListingActions } from "@/components/marketing/marketplace/listing-actions";
import { marketingMetadata } from "@/lib/marketing/metadata";
import { categoryLabel } from "@/lib/marketplace/categories";

export const metadata = marketingMetadata(
  "Marketplace listing",
  "A listing on the PlayaOS Burning Man community marketplace.",
);

// Live listing data, looked up per request.
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Load a listing's images as short-lived signed URLs from the public API (which
 * holds the service role + signs them). Best-effort — if the API URL is unset or
 * the call fails, the page renders without a gallery rather than erroring.
 */
async function loadListingImages(listingId: string): Promise<ListingImage[]> {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!baseUrl) return [];
  try {
    const client = createPublicMarketplaceClient({ baseUrl, getToken: () => null });
    // Bound the call: a stalled (but accepting) API would otherwise hang the
    // force-dynamic render for undici's ~300s default, not degrade gracefully.
    const { images } = await client.listListingImages(listingId, AbortSignal.timeout(2000));
    return images;
  } catch {
    return [];
  }
}

export default async function ListingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // A non-UUID id can't be a listing — 404 rather than letting a Postgres cast error throw.
  if (!UUID_RE.test(id)) notFound();

  const listing = await getPublicListingById(id);
  if (!listing) notFound();

  const images = await loadListingImages(id);
  const price = listing.price != null ? `$${listing.price.toLocaleString()}` : null;
  const posted = listing.createdAt ? new Date(listing.createdAt).toLocaleDateString() : null;

  return (
    <>
      <section className="playa-band-night px-4 py-14 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-3xl">
          <Link
            href="/marketplace"
            className="text-[var(--playa-alkali)]/70 text-sm transition hover:text-[var(--playa-alkali)]"
          >
            ← Back to marketplace
          </Link>

          <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
            <h1 className="playa-display font-semibold text-3xl text-[var(--playa-alkali)] sm:text-4xl">
              {listing.title}
            </h1>
            {price ? (
              <span className="rounded-full bg-[var(--playa-ember)]/20 px-4 py-1.5 font-semibold text-[var(--playa-ember)] text-lg">
                {price}
              </span>
            ) : null}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-[var(--playa-alkali)]/60 text-sm">
            <span className="rounded-full bg-[var(--playa-alkali)]/10 px-3 py-0.5 font-medium uppercase tracking-wide">
              {categoryLabel(listing.category)}
            </span>
            {listing.location ? <span>· {listing.location}</span> : null}
            {posted ? <span>· Posted {posted}</span> : null}
          </div>
        </div>
      </section>

      <section className="playa-band-sand px-4 py-14 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-3xl">
          {images.length > 0 ? (
            <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {images.map((img, i) => (
                // Plain <img>: signed URLs expire, so they must not be cached/re-fetched
                // by next/image (which would defeat the anti-hotlink expiry + add egress).
                <img
                  key={img.position}
                  src={img.url}
                  alt={`${listing.title} (${i + 1} of ${images.length})`}
                  // Eager-load the (likely above-the-fold) first image for LCP; lazy the rest.
                  loading={i === 0 ? "eager" : "lazy"}
                  fetchPriority={i === 0 ? "high" : undefined}
                  className="aspect-square w-full rounded-xl object-cover"
                />
              ))}
            </div>
          ) : null}

          <div className="playa-card-sand whitespace-pre-wrap rounded-2xl p-6 text-[var(--playa-night)]/80 leading-relaxed sm:p-8">
            {listing.body}
          </div>

          <div className="mt-8">
            <ListingActions listingId={id} />
          </div>
        </div>
      </section>
    </>
  );
}
