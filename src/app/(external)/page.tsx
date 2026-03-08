import { cache } from "react";

import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";

import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import type { Metadata } from "next";

import { getCampFeatures } from "@/config/camp";
import { getLandingDefaults, getLandingStory } from "@/lib/cms/landing";
import { getHeroProps, getLogoProps } from "@/lib/cms/site-settings";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { type ResolvedOrg, resolveOrgFromHost } from "@/lib/org-context";

import { LandingSections } from "./blocks";
import { MarketingPage } from "./marketing-page";

const MARKETING_TITLE = "PlayaOS — The operating system for Burning Man theme camps";
const MARKETING_DESCRIPTION =
  "Applications, dues, shifts, logistics, documents — one platform so camp leads can stop wrangling spreadsheets and start building community.";

function getLandingDescription(): string {
  return getCampFeatures().offersMeals
    ? "Join our participatory theme camp at Burning Man — community, meals, and shared resources."
    : "Join our participatory theme camp at Burning Man — community and shared resources.";
}

const getOrg = cache(async (): Promise<ResolvedOrg | null> => {
  const hdrs = await headers();
  const host = hdrs.get("x-org-host") ?? hdrs.get("host") ?? "";
  try {
    return await resolveOrgFromHost(host);
  } catch {
    return null;
  }
});

export async function generateMetadata(): Promise<Metadata> {
  const org = await getOrg();

  if (!org) {
    return {
      title: MARKETING_TITLE,
      description: MARKETING_DESCRIPTION,
      openGraph: {
        title: MARKETING_TITLE,
        description: MARKETING_DESCRIPTION,
        siteName: "PlayaOS",
        locale: "en_US",
        type: "website",
      },
      twitter: {
        card: "summary_large_image",
        title: MARKETING_TITLE,
        description: MARKETING_DESCRIPTION,
      },
    };
  }

  const title = `${org.name} | Theme Camp`;
  const description = getLandingDescription();

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      siteName: org.name,
      locale: "en_US",
      type: "website",
      images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/opengraph-image"],
    },
  };
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const org = await getOrg();
  if (!org) {
    return <MarketingPage />;
  }

  const params = await searchParams;
  const isDraft = params.draft === "true";
  const version = isDraft ? ("draft" as const) : ("published" as const);

  const [{ userId: clerkUserId }, landingStory, logo, hero] = await Promise.all([
    auth(),
    getLandingStory(version),
    getLogoProps(),
    getHeroProps(),
  ]);

  const sections = landingStory?.content.sections;

  // Determine dashboard link for authenticated users
  let dashboardHref: string | null = null;
  if (clerkUserId) {
    const profile = await db.query.profiles.findFirst({
      where: eq(profiles.clerkUserId, clerkUserId),
      columns: { role: true, status: true },
    });
    if (!profile) {
      dashboardHref = "/apply";
    } else if (profile.status === "pending") {
      dashboardHref = "/apply/status";
    } else if (profile.role === "admin") {
      dashboardHref = "/admin/dashboard";
    } else {
      dashboardHref = "/member/dashboard";
    }
  }

  return (
    <div data-theme="lemonade" className="flex min-h-screen flex-col items-center bg-base-100 px-4 py-8">
      {/* Logo */}
      <div className="mb-8">
        <Image src={logo.src} alt={logo.alt} width={200} height={200} className="rounded-2xl" />
      </div>

      <div className="w-full max-w-md sm:max-w-lg">
        <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
          <div className="space-y-6 bg-white px-4 py-6 sm:px-6 sm:py-8">
            {sections && sections.length > 0 ? (
              <LandingSections sections={sections} dashboardHref={dashboardHref} />
            ) : (
              <LandingPageFallback dashboardHref={dashboardHref} heroSrc={hero.src} heroAlt={hero.alt} />
            )}
          </div>
        </div>

        {/* Footer links */}
        <footer className="mt-8 flex justify-center gap-4 text-base-content/60 text-sm">
          <Link href="/terms" className="hover:text-base-content hover:underline">
            Terms of Service
          </Link>
          <span>·</span>
          <Link href="/privacy" className="hover:text-base-content hover:underline">
            Privacy Policy
          </Link>
        </footer>
      </div>
    </div>
  );
}

function LandingPageFallback({
  dashboardHref,
  heroSrc,
  heroAlt,
}: {
  dashboardHref: string | null;
  heroSrc: string;
  heroAlt: string;
}) {
  const d = getLandingDefaults().hero;

  return (
    <>
      {/* Hero section */}
      <div className="text-center">
        <h1 className="mb-2 font-bold text-3xl">{d.title}</h1>
        <p className="text-base-content/80">{d.subtitle}</p>
      </div>

      {/* Camp photo */}
      <div className="overflow-hidden rounded-lg">
        <div className="relative h-48 w-full">
          <Image src={heroSrc} alt={heroAlt} fill className="object-cover" priority />
        </div>
      </div>

      {/* About */}
      <div className="space-y-3 text-center">
        <p className="text-base-content/80 text-sm">{d.description}</p>
        <ul className="space-y-1 text-base-content/60 text-sm">
          {d.perks.map((perk) => (
            <li key={perk}>{perk}</li>
          ))}
        </ul>
      </div>

      {/* CTA buttons */}
      <div className="space-y-3">
        <Link href="/apply" className="btn btn-primary btn-block">
          {d.apply_button_text}
        </Link>
        {dashboardHref ? (
          <Link href={dashboardHref} className="btn btn-outline btn-block">
            Go to Dashboard
          </Link>
        ) : (
          <Link href="/login" className="btn btn-outline btn-block">
            {d.login_button_text}
          </Link>
        )}
      </div>

      {/* Check status link */}
      {!dashboardHref && (
        <p className="text-center text-base-content/60 text-sm">
          {d.status_text}{" "}
          <Link href="/apply/status" className="link link-primary">
            {d.status_link_text}
          </Link>
        </p>
      )}
    </>
  );
}
