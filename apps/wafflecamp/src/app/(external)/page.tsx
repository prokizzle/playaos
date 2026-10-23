import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import type { Metadata } from "next";

/** Home uses marketing shell with auth + Sanity live / visual editing — must not be statically cached. */
export const dynamic = "force-dynamic";

import { getRedirectPathForProfile } from "@/lib/contracts/login-redirect";
import { getCurrentMember, getPlayaos } from "@/lib/playaos";
import { globalBackend } from "@/lib/playaos/flag";
import { getMemberToken } from "@/lib/playaos/token";
import { getProfileById } from "@/lib/queries";

const FAQ_ITEMS = [
  {
    question: "What is Waffles & House?",
    answer:
      "Waffles & House is a ~100 person participatory Burning Man theme camp. We serve waffles and craft cocktails to the playa community, throw epic morning house music dance parties, and host the world-famous WaffOlympics. We provide full camp infrastructure including power, showers, shade structures, and family-style meals.",
  },
  {
    question: "How do I apply to join?",
    answer:
      "Visit wafflecamp.com/apply to start your application. Enter your email and we'll send you a secure link. The application takes about 5 minutes and covers your contact info, connection to camp, logistics, and participation plans.",
  },
  {
    question: "What are camp dues?",
    answer:
      "Camp dues are sliding scale from $995 to $3,747 per person. Dues cover infrastructure including power, showers, porta potties, meals, shade structures, and more. We're a 501(c)(3) nonprofit — amounts above the $995 base are tax-deductible donations to our scholarship fund.",
  },
  {
    question: "What is expected of camp members?",
    answer:
      "Every member participates in camp operations through shifts — waffle making, bartending, dinner prep, and cleanup. We're a participatory community, not a vacation resort. Members are expected to be self-reliant, attend one mandatory pre-event meeting, and contribute to camp life.",
  },
  {
    question: "When does Burning Man take place?",
    answer:
      "Burning Man takes place in late August through early September in Black Rock City, Nevada. Build week begins before the gates open. Check burningman.org for the exact dates each year.",
  },
];

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ_ITEMS.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: item.answer,
    },
  })),
};

import { sanityFetch } from "@/lib/sanity/client";
import { isMarketingSiteEnabled } from "@/lib/sanity/feature-flag";
import { urlFor } from "@/lib/sanity/image";
import { HOME_PAGE_QUERY } from "@/lib/sanity/queries";
import type { MarketingPage } from "@/lib/sanity/types";
import { getJsonLdScriptHtml } from "@/lib/security/html";
import { getLandingStory, LANDING_DEFAULTS, type LandingBlok } from "@/lib/storyblok/landing";
import { createClient } from "@/lib/supabase/server";

import { LandingSections } from "./blocks";
import { MarketingHomePage } from "./marketing-home";

export async function generateMetadata(): Promise<Metadata> {
  if (isMarketingSiteEnabled()) {
    const { data } = await sanityFetch({ query: HOME_PAGE_QUERY });
    const page = data as MarketingPage | null;
    return {
      title: page?.seo?.metaTitle ?? "Waffles & House | Burning Man Theme Camp",
      description:
        page?.seo?.metaDescription ??
        "Welcome to Waffles and House, the ultimate Burning Man camp for music lovers and waffle enthusiasts.",
      openGraph: page?.seo?.ogImage
        ? { images: [{ url: urlFor(page.seo.ogImage).width(1200).height(630).url() }] }
        : undefined,
    };
  }

  return {
    title: "Waffles & House | Burning Man Theme Camp",
    description:
      "Join Waffles & House, a participatory theme camp at Burning Man serving unlimited waffles, house music, and community.",
  };
}

export default async function Home() {
  const [identity, landingStory] = await Promise.all([
    (async () => {
      if (globalBackend() === "playaos") {
        const member = await getCurrentMember();
        if (!member) return { user: null, profile: null };
        const token = await getMemberToken();
        const profile = token ? await getPlayaos(token).members.getById("me") : null;
        return { user: member, profile };
      }
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const { data: profile } = user ? await getProfileById(supabase, user.id, "role, status") : { data: null };
      return { user, profile };
    })(),
    getLandingStory("published"),
  ]);
  const { user, profile } = identity;

  const sections = landingStory?.content.sections;

  // Show landing page for unauthenticated users
  if (!user) {
    const jsonLdScript = (
      // biome-ignore lint/security/noDangerouslySetInnerHtml: FAQPage JSON-LD is serialized with getJsonLdScriptHtml
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: getJsonLdScriptHtml(faqJsonLd) }} />
    );

    if (isMarketingSiteEnabled()) {
      return (
        <>
          {jsonLdScript}
          <MarketingHomePage />
        </>
      );
    }

    return (
      <>
        {jsonLdScript}
        <LegacyLandingShell sections={sections} />
      </>
    );
  }

  if (!profile) {
    redirect("/apply");
  }

  if (profile.status === "pending") {
    redirect("/apply/status");
  }

  const dashboardHref = getRedirectPathForProfile({ role: profile.role, status: profile.status });

  // Show landing page with a dashboard shortcut for logged-in users
  if (isMarketingSiteEnabled()) {
    return (
      <>
        <DashboardBanner href={dashboardHref} />
        <MarketingHomePage />
      </>
    );
  }

  return <LegacyLandingShell sections={sections} banner={<DashboardBanner href={dashboardHref} />} />;
}

function LegacyLandingShell({ sections, banner }: { sections: LandingBlok[] | undefined; banner?: React.ReactNode }) {
  return (
    <div data-theme="cyberpunk" className="flex min-h-screen flex-col items-center bg-base-100 px-4 py-8">
      {banner}
      {/* Logo */}
      <div className="mb-8">
        <Image src="/wafflecamp.webp" alt="Waffles & House" width={200} height={200} className="rounded-2xl" />
      </div>

      <div className="w-full max-w-md sm:max-w-lg" data-theme-preset="waffles">
        <div className="mockup-window border border-base-300 bg-base-100 shadow-lg">
          <div className="space-y-6 bg-white px-4 py-6 sm:px-6 sm:py-8">
            {sections && sections.length > 0 ? <LandingSections sections={sections} /> : <LandingPageFallback />}
          </div>
        </div>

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

function DashboardBanner({ href }: { href: string }) {
  return (
    <div className="w-full bg-base-200 px-4 py-2 text-center text-sm">
      You&apos;re signed in.{" "}
      <Link href={href} className="link link-primary font-medium">
        Go to your dashboard →
      </Link>
    </div>
  );
}

function LandingPageFallback() {
  const d = LANDING_DEFAULTS.hero;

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
          <Image
            src="/camp-photo.webp"
            alt="Waffles & House camp serving waffles at Burning Man"
            fill
            className="object-cover"
            priority
          />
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
        <Link href="/login" className="btn btn-outline btn-block">
          {d.login_button_text}
        </Link>
      </div>

      {/* Check status link */}
      <p className="text-center text-base-content/60 text-sm">
        {d.status_text}{" "}
        <Link href="/apply/status" className="link link-primary">
          {d.status_link_text}
        </Link>
      </p>
    </>
  );
}
