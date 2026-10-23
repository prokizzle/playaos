import Image from "next/image";
import Link from "next/link";

import type { Metadata } from "next";

import { logWarning } from "@/lib/errors/logger";
import { sanityFetch } from "@/lib/sanity/live";
import { PAGE_BY_SLUG_QUERY } from "@/lib/sanity/queries";
import type { MarketingPage } from "@/lib/sanity/types";
import { getJsonLdScriptHtml } from "@/lib/security/html";

import { generatePageMetadata } from "../components/generate-page-metadata";
import type { SectionArtwork } from "../components/section-renderer";
import { SectionRenderer } from "../components/section-renderer";

const JOIN_ARTWORK: SectionArtwork = {
  heroBackground: "/images/marketing/playa-night.jpg",
  heroOverlay: "/images/marketing/disco-ball-logo.webp",
  heroOverlayAlt: "Waffles & House disco ball logo",
  ctaAccent: "/images/marketing/application-cat.png",
  ctaAccentAlt: "Application cat with clipboard",
  textAccents: {
    text1: {
      image: "/images/marketing/waffle-cats.png",
      alt: "Cats gathered around a waffle",
    },
  },
};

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

export async function generateMetadata(): Promise<Metadata> {
  return generatePageMetadata("join", {
    title: "Join Us | Waffles & House",
    description:
      "Join Waffles & House, a ~100 person participatory Burning Man theme camp. Learn about camp life, dues, shifts, and how to apply.",
  });
}

export default async function JoinPage() {
  const { data } = await sanityFetch({ query: PAGE_BY_SLUG_QUERY, params: { slug: "join" } });
  const page = data as MarketingPage | null;

  if (!page) {
    logWarning("Join page: no Sanity content found, rendering fallback", { action: "JoinPage" });
    return (
      <div>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: FAQPage JSON-LD is serialized with getJsonLdScriptHtml */}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: getJsonLdScriptHtml(faqJsonLd) }} />
        <div className="relative flex min-h-[60vh] items-center justify-center overflow-hidden bg-neutral text-neutral-content">
          <Image src="/images/marketing/playa-night.jpg" alt="" fill className="object-cover" priority sizes="100vw" />
          <div className="absolute inset-0 bg-black/60" />
          <div className="relative z-10 mx-auto max-w-3xl px-6 text-center">
            <Image
              src="/images/marketing/disco-ball-logo.webp"
              alt="Waffles & House logo"
              width={160}
              height={160}
              className="marketing-scale-in mx-auto mb-8 h-auto w-32 md:w-40"
            />
            <h1 className="marketing-fade-up mb-6 font-black text-5xl md:text-7xl">Join the Family</h1>
            <p className="marketing-fade-up marketing-delay-1 mb-10 text-lg text-neutral-content/80">
              Ready to serve waffles, spin records, and build community on the playa?
            </p>
            <Link
              href="/apply"
              className="marketing-fade-up marketing-delay-2 inline-block bg-primary px-10 py-4 font-bold text-lg text-primary-content transition-all duration-200 hover:translate-y-[-2px] hover:shadow-[0_4px_0_0_rgba(0,0,0,1)]"
            >
              Apply Now
            </Link>
          </div>
        </div>

        {/* What is Waffles & House */}
        <div className="px-6 py-16 md:py-24">
          <div className="mx-auto max-w-3xl">
            <h2 className="mb-6 font-black text-3xl md:text-4xl">
              <span className="border-primary border-b-4 pb-1">What is Waffles & House?</span>
            </h2>
            <p className="text-base-content/80 text-lg leading-relaxed">
              Waffles & House is a ~100 person participatory Burning Man theme camp. We serve waffles and craft
              cocktails, throw morning house music dance parties, and host the world-famous WaffOlympics — all powered
              by a volunteer community that&apos;s been building together since 2018. We provide full camp
              infrastructure including power, showers, shade structures, and family-style meals.
            </p>
          </div>
        </div>

        {/* What to Expect */}
        <div className="bg-base-200 px-6 py-16 md:py-24">
          <div className="mx-auto grid max-w-5xl items-center gap-12 md:grid-cols-2">
            <div>
              <h2 className="mb-6 font-black text-3xl md:text-4xl">
                <span className="border-primary border-b-4 pb-1">What to Expect</span>
              </h2>
              <div className="space-y-4 text-base-content/80 text-lg leading-relaxed">
                <p>
                  Our mission is to maintain a diverse family with different skills, resources, and life experiences.
                  This is a camp where everyone participates.
                </p>
                <p>Camp dues are on a sliding scale. All approved members can submit payment via our payment portal.</p>
              </div>
            </div>
            <div className="flex justify-center">
              <Image
                src="/images/marketing/application-cat.png"
                alt="Application cat"
                width={300}
                height={300}
                className="h-auto w-60"
              />
            </div>
          </div>
        </div>

        {/* FAQ */}
        <div className="px-6 py-16 md:py-24">
          <div className="mx-auto max-w-3xl">
            <h2 className="mb-8 font-black text-3xl md:text-4xl">
              <span className="border-primary border-b-4 pb-1">Frequently Asked Questions</span>
            </h2>
            <div className="space-y-4">
              {FAQ_ITEMS.map((item) => (
                <details key={item.question} className="group rounded-lg border border-base-300 bg-base-100">
                  <summary className="cursor-pointer px-5 py-4 font-semibold">{item.question}</summary>
                  <p className="px-5 pb-4 text-base-content/70">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </div>

        {/* CTA */}
        <div className="bg-neutral px-6 py-16 text-center text-neutral-content md:py-24">
          <h2 className="mb-4 font-black text-3xl md:text-4xl">Ready to Join?</h2>
          <p className="mb-8 text-neutral-content/80">Applications are open. It only takes 5 minutes.</p>
          <Link
            href="/apply"
            className="inline-block bg-primary px-10 py-4 font-bold text-lg text-primary-content transition-all duration-200 hover:translate-y-[-2px] hover:shadow-[0_4px_0_0_rgba(0,0,0,1)]"
          >
            Apply Now
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: FAQPage JSON-LD is serialized with getJsonLdScriptHtml */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: getJsonLdScriptHtml(faqJsonLd) }} />
      <SectionRenderer sections={page.sections} artwork={JOIN_ARTWORK} />
    </>
  );
}
