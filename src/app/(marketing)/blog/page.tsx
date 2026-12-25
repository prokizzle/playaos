import Link from "next/link";

import { MarketingCta } from "@/components/marketing/marketing-cta";
import { listPosts } from "@/lib/blog/posts";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const dynamic = "force-static";

export const metadata = marketingMetadata(
  "The Build Log",
  "Engineering notes from building PlayaOS — an open-source camp operating system for Burning Man theme camps. Decisions, trade-offs, and the things we had to redo.",
);

function formatDate(date: string): string {
  // `date` is validated `YYYY-MM-DD`; render it at a fixed UTC instant so the
  // build server's timezone can't shift the displayed day.
  return new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

export default async function BlogIndexPage() {
  const posts = await listPosts();

  return (
    <>
      <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-3xl text-center">
          <p className="font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-[0.2em]">The Build Log</p>
          <h1 className="playa-display mt-4 font-semibold text-4xl text-[var(--playa-alkali)] sm:text-5xl">
            Lessons from building camp management software
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-[var(--playa-alkali)]/75 text-lg">
            PlayaOS is a camp operating system built and operated by engineers. This is where we write down the
            decisions — the ones that worked and the ones we had to redo.
          </p>
          <p className="mt-6 text-[var(--playa-alkali)]/60 text-sm">
            Subscribe via{" "}
            <Link href="/blog/rss.xml" className="link link-hover text-[var(--playa-ember)]">
              RSS
            </Link>
            . No newsletter, no tracking.
          </p>
        </div>
      </section>

      <section className="playa-band-sand px-4 py-16 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-3xl">
          {posts.length === 0 ? (
            <p className="text-center text-[var(--playa-night)]/70">
              No posts yet — the first one is on its way. Subscribe to the{" "}
              <Link href="/blog/rss.xml" className="link link-hover text-[var(--playa-burnt-text)]">
                RSS feed
              </Link>{" "}
              to catch it.
            </p>
          ) : (
            <ul className="space-y-10">
              {posts.map((post) => (
                <li key={post.slug} className="playa-card-sand rounded-2xl p-6 sm:p-8">
                  <article>
                    <p className="text-[var(--playa-burnt-text)] text-xs uppercase tracking-wider">
                      <time dateTime={post.date}>{formatDate(post.date)}</time>
                      <span aria-hidden="true"> · </span>
                      {post.readingMinutes} min read
                    </p>
                    <h2 className="playa-display mt-2 font-semibold text-2xl text-[var(--playa-night)]">
                      <Link href={`/blog/${post.slug}`} className="transition hover:text-[var(--playa-burnt-text)]">
                        {post.title}
                      </Link>
                    </h2>
                    <p className="mt-3 text-[var(--playa-night)]/75">{post.summary}</p>
                    {post.tags.length > 0 && (
                      <ul className="mt-4 flex flex-wrap gap-2">
                        {post.tags.map((tag) => (
                          <li
                            key={tag}
                            className="rounded-full border border-[var(--playa-burnt)]/25 px-3 py-0.5 text-[var(--playa-burnt-text)] text-xs"
                          >
                            {tag}
                          </li>
                        ))}
                      </ul>
                    )}
                  </article>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <MarketingCta />
    </>
  );
}
