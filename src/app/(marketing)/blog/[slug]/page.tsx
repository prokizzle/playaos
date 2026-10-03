import Link from "next/link";
import { notFound } from "next/navigation";

import type { Metadata } from "next";
import { compileMDX } from "next-mdx-remote/rsc";

import { MarketingCta } from "@/components/marketing/marketing-cta";
import { getPost, listPosts } from "@/lib/blog/posts";
import { getMarketingSiteUrl } from "@/lib/marketing/app-url";

// Content is read from disk at build time; there is no runtime data fetching.
export const dynamic = "force-static";

export async function generateStaticParams() {
  return (await listPosts()).map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const post = await getPost(slug);
  if (!post) return {};

  const siteUrl = getMarketingSiteUrl();
  const url = `${siteUrl}/blog/${post.slug}`;
  // Social cards don't get the root `%s | PlayaOS` title template, so brand here.
  const brandedTitle = `${post.title} | PlayaOS`;

  return {
    title: post.title,
    description: post.summary,
    alternates: { canonical: url },
    openGraph: {
      title: brandedTitle,
      description: post.summary,
      siteName: "PlayaOS",
      locale: "en_US",
      type: "article",
      url,
      publishedTime: `${post.date}T00:00:00Z`,
      tags: post.tags,
      // The image is added by the sibling `opengraph-image.tsx` route.
    },
    twitter: { card: "summary_large_image", title: brandedTitle, description: post.summary },
  };
}

function formatDate(date: string): string {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getPost(slug);
  if (!post) notFound();

  // Frontmatter is already stripped by `getPost`; compile only the body.
  const { content } = await compileMDX({ source: post.body, options: { parseFrontmatter: false } });

  return (
    <>
      <section className="playa-band-night px-4 py-16 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-3xl">
          <Link
            href="/blog"
            aria-label="Back to The Build Log"
            className="text-[var(--playa-alkali)]/60 text-sm transition hover:text-[var(--playa-alkali)]"
          >
            <span aria-hidden="true">←</span> The Build Log
          </Link>
          <h1 className="playa-display mt-6 font-semibold text-3xl text-[var(--playa-alkali)] sm:text-4xl">
            {post.title}
          </h1>
          <p className="mt-4 text-[var(--playa-alkali)]/60 text-sm">
            <time dateTime={post.date}>{formatDate(post.date)}</time>
            <span aria-hidden="true"> · </span>
            {post.readingMinutes} min read
          </p>
          {post.tags.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2">
              {post.tags.map((tag) => (
                <li
                  key={tag}
                  className="rounded-full border border-[var(--playa-ember)]/30 px-3 py-0.5 text-[var(--playa-ember)] text-xs"
                >
                  {tag}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="playa-band-sand px-4 py-12 lg:px-8 lg:py-16">
        {/* Static, CSS-first prose — no client component, no syntax-highlighter runtime. */}
        <div className="playa-prose mx-auto max-w-2xl text-[var(--playa-night)]">{content}</div>
      </section>

      <MarketingCta />
    </>
  );
}
