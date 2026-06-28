import Link from "next/link";
import { notFound } from "next/navigation";

import { getPublicListingById } from "@playa-os/db";

import { marketingMetadata } from "@/lib/marketing/metadata";
import { categoryLabel } from "@/lib/marketplace/categories";

export const metadata = marketingMetadata(
  "Marketplace listing",
  "A listing on the PlayaOS Burning Man community marketplace.",
);

// Live listing data, looked up per request.
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function ListingDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // A non-UUID id can't be a listing — 404 rather than letting a Postgres cast error throw.
  if (!UUID_RE.test(id)) notFound();

  const listing = await getPublicListingById(id);
  if (!listing) notFound();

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
          <div className="playa-card-sand whitespace-pre-wrap rounded-2xl p-6 text-[var(--playa-night)]/80 leading-relaxed sm:p-8">
            {listing.body}
          </div>
        </div>
      </section>
    </>
  );
}
