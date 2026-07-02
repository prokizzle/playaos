import { campUrl, fetchPublicDirectory } from "@/lib/marketing/directory";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "Camp Directory",
  "Browse Burning Man theme camps — find a camp by name or community and visit their public page.",
);

// Live data + search params — never statically cached.
export const dynamic = "force-dynamic";

const MAX_QUERY_LENGTH = 100;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function DirectoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; community?: string | string[] }>;
}) {
  const sp = await searchParams;
  const q = first(sp.q)?.trim().slice(0, MAX_QUERY_LENGTH) || undefined;
  const community = first(sp.community)?.trim() || undefined;

  const camps = await fetchPublicDirectory({ q, community });

  return (
    <div className="mx-auto max-w-5xl px-4 py-16 lg:px-8">
      <h1 className="font-semibold text-3xl sm:text-4xl">Camp Directory</h1>
      <p className="mt-3 max-w-2xl text-base-content/70">
        Find a Burning Man theme camp by name and visit their public page.
      </p>

      <form action="/directory" method="get" className="mt-8 flex max-w-md gap-2">
        <input
          type="search"
          name="q"
          aria-label="Search camps"
          defaultValue={q ?? ""}
          placeholder="Search camps…"
          maxLength={MAX_QUERY_LENGTH}
          className="input input-bordered flex-1"
        />
        {community && <input type="hidden" name="community" value={community} />}
        <button type="submit" className="btn btn-primary">
          Search
        </button>
      </form>

      {camps.length === 0 ? (
        <p className="mt-12 text-base-content/60">
          {q ? `No camps match "${q}".` : "No camps are listed yet — check back soon."}
        </p>
      ) : (
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {camps.map((camp) => (
            <a
              key={camp.id}
              href={campUrl(camp.slug)}
              className="block rounded-lg border border-base-300 p-4 transition-colors hover:border-primary"
            >
              <div className="flex items-center gap-3">
                {camp.logoUrl && (
                  // biome-ignore lint/performance/noImgElement: external upstream camp logos, not app assets
                  <img src={camp.logoUrl} alt="" className="h-10 w-10 rounded object-cover" loading="lazy" />
                )}
                <div>
                  <h2 className="font-semibold">{camp.name}</h2>
                  {camp.community && <p className="text-base-content/50 text-xs">{camp.community.name}</p>}
                </div>
              </div>
              {camp.tagline && <p className="mt-3 line-clamp-2 text-base-content/80 text-sm">{camp.tagline}</p>}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
