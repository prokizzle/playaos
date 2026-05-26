import { cache } from "react";

import { headers } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

import { getCampFeatures } from "@playa-os/portal-data/config/camp";
import { Button } from "@playaos/ui-kit";
import { and, eq, isNull } from "drizzle-orm";
import type { Metadata } from "next";

import { getHeroProps, getLogoProps } from "@/lib/branding/site-images";
import { db } from "@/lib/drizzle";
import { profiles } from "@/lib/drizzle/schema/schema";
import { type ResolvedOrg, resolveOrgFromHost } from "@/lib/org-context";
import { createServerSupabaseClient } from "@/lib/supabase-server";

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
  if (!org) return {};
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
      images: [{ url: "/camp/opengraph-image", width: 1200, height: 630, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/camp/opengraph-image"],
    },
  };
}

export default async function Home() {
  const org = await getOrg();
  if (!org) {
    notFound();
  }

  const logo = getLogoProps(org);
  const hero = getHeroProps(org);

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Determine dashboard link for authenticated users
  let dashboardHref: string | null = null;
  if (user) {
    let profile = await db.query.profiles.findFirst({
      where: and(eq(profiles.supabaseUserId, user.id), eq(profiles.orgId, org.id)),
      columns: { role: true, status: true },
    });
    // Fallback: legacy invite profiles linked by confirmed email and not yet claimed by Supabase.
    if (!profile && user.email && user.email_confirmed_at) {
      profile = await db.query.profiles.findFirst({
        where: and(eq(profiles.email, user.email), eq(profiles.orgId, org.id), isNull(profiles.supabaseUserId)),
        columns: { role: true, status: true },
      });
    }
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
    <div className="flex min-h-screen flex-col items-center px-4 py-8">
      {/* Logo */}
      <div className="mb-8">
        <Image src={logo.src} alt={logo.alt} width={200} height={200} className="rounded-2xl" />
      </div>

      <div className="w-full max-w-md sm:max-w-lg">
        <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
          <div className="space-y-6 bg-base-100 px-4 py-6 sm:px-6 sm:py-8">
            <LandingPageFallback dashboardHref={dashboardHref} heroSrc={hero.src} heroAlt={hero.alt} org={org} />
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

const LANDING_PERKS = getCampFeatures().offersMeals
  ? ["Community meals and shared resources", "Power, water, showers & shade structures", "Shared spaces and events"]
  : ["Community and shared resources", "Power, water, showers & shade structures", "Shared spaces and events"];

function LandingPageFallback({
  dashboardHref,
  heroSrc,
  heroAlt,
  org,
}: {
  dashboardHref: string | null;
  heroSrc: string;
  heroAlt: string;
  org: ResolvedOrg;
}) {
  return (
    <>
      <div className="text-center">
        <h1 className="mb-2 font-bold text-3xl">{org.name}</h1>
        <p className="text-base-content/80">{org.tagline ?? "A Burning Man Theme Camp"}</p>
      </div>

      <div className="overflow-hidden rounded-lg">
        <div className="relative h-48 w-full">
          <Image src={heroSrc} alt={heroAlt} fill className="object-cover" priority />
        </div>
      </div>

      <div className="space-y-3 text-center">
        <p className="text-base-content/80 text-sm">
          {org.description ?? `We're a participatory community on the playa. Join us!`}
        </p>
        {!org.description && (
          <ul className="space-y-1 text-base-content/60 text-sm">
            {LANDING_PERKS.map((perk) => (
              <li key={perk}>{perk}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-3">
        <Button asChild variant="primary" className="btn-block">
          <Link href="/apply">Apply to Join</Link>
        </Button>
        {dashboardHref ? (
          <Button asChild variant="outline" className="btn-block">
            <Link href={dashboardHref}>Go to Dashboard</Link>
          </Button>
        ) : (
          <Button asChild variant="outline" className="btn-block">
            <Link href="/login">Member Login</Link>
          </Button>
        )}
      </div>

      {!dashboardHref && (
        <p className="text-center text-base-content/60 text-sm">
          Already applied?{" "}
          <Link href="/apply/status" className="link link-primary">
            Check your application status
          </Link>
        </p>
      )}
    </>
  );
}
