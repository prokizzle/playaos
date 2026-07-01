import { marketingMetadata } from "@/lib/marketing/metadata";
import { fetchPublicArt } from "@/lib/marketing/playa";

export const metadata = marketingMetadata(
  "Art",
  "Browse Burning Man art installations — large-scale works, interactive pieces, and the artists behind them.",
);

// Live upstream data — never statically cached.
export const dynamic = "force-dynamic";

export default async function ArtPage() {
  const art = await fetchPublicArt();

  return (
    <div className="mx-auto max-w-5xl px-4 py-16 lg:px-8">
      <h1 className="font-semibold text-3xl sm:text-4xl">Playa Art</h1>
      <p className="mt-3 max-w-2xl text-base-content/70">
        Large-scale installations, interactive works, and the artists behind them — the art of Burning Man, free to
        browse.
      </p>

      {art.length === 0 ? (
        <p className="mt-12 text-base-content/60">Art isn't available right now — check back soon.</p>
      ) : (
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {art.map((piece) => {
            const thumbnail = piece.images?.[0]?.thumbnail_url;
            return (
              <article key={piece.uid} className="overflow-hidden rounded-lg border border-base-300">
                {thumbnail && (
                  // Upstream BM CDN URLs — a plain img avoids next/image remote-domain config.
                  // biome-ignore lint/performance/noImgElement: external upstream thumbnails, not app assets
                  <img src={thumbnail} alt={piece.name} className="aspect-video w-full object-cover" loading="lazy" />
                )}
                <div className="p-4">
                  <h2 className="font-semibold">{piece.name}</h2>
                  {piece.artist && <p className="mt-1 text-base-content/60 text-sm">by {piece.artist}</p>}
                  {piece.description && (
                    <p className="mt-2 line-clamp-3 text-base-content/80 text-sm">{piece.description}</p>
                  )}
                  {piece.location_string && (
                    <p className="mt-2 text-base-content/50 text-xs">{piece.location_string}</p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
