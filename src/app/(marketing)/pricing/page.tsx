import Link from "next/link";

import { MarketingCta } from "@/components/marketing/marketing-cta";
import { getMarketingAppUrl } from "@/lib/marketing/app-url";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "Pricing",
  "Free for small camps, fair pricing as you grow. Dues split real costs, and so does PlayaOS: the price covers the tool, nothing more.",
);

const FREE_FEATURES = [
  "Up to 25 members",
  "Roster and member profiles",
  "Applications and vibe checks",
  "Shelter assignments",
  "Shift scheduling",
] as const;

const GROWING_FEATURES = [
  "Unlimited members",
  "Everything in Free",
  "Online dues through Givebutter",
  "Kitchen ops and AI briefings",
  "Hands-on help during crunch week",
] as const;

function PlanCheck() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="mt-0.5 h-5 w-5 shrink-0 text-[var(--playa-burnt)]"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
}

export default function PricingPage() {
  const appUrl = getMarketingAppUrl();

  return (
    <>
      <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-3xl text-center">
          <p className="font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-[0.2em]">Pricing</p>
          <h1 className="playa-display mt-4 font-semibold text-4xl text-[var(--playa-alkali)] sm:text-5xl">
            Pricing that scales from a tiny camp to a small city
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-[var(--playa-alkali)]/75 text-lg">
            Start free and grow when you need to. Dues split the real cost of shared infrastructure, and PlayaOS works
            the same way. We never charge per person, and the price you see is the price you pay.
          </p>
        </div>
      </section>

      <section className="playa-band-sand px-4 py-20 lg:px-8 lg:py-24">
        <div className="mx-auto grid max-w-4xl grid-cols-1 gap-8 md:grid-cols-2">
          <div className="playa-card-sand flex flex-col rounded-2xl p-8">
            <h2 className="playa-display font-semibold text-2xl text-[var(--playa-night)]">Free</h2>
            <p className="mt-1 text-[var(--playa-night)]/70 text-sm">For small and first-year camps</p>
            <ul className="mt-6 flex-1 space-y-3">
              {FREE_FEATURES.map((feature) => (
                <li key={feature} className="flex items-start gap-3">
                  <PlanCheck />
                  <span className="text-[var(--playa-night)]/80 text-sm">{feature}</span>
                </li>
              ))}
            </ul>
            <a
              href={`${appUrl}/login`}
              className="mt-8 inline-flex items-center justify-center rounded-full border border-[var(--playa-burnt)]/40 px-6 py-3 font-semibold text-[var(--playa-burnt-text)] transition hover:bg-[var(--playa-burnt)]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-burnt)] focus-visible:outline-offset-2"
            >
              Start free
            </a>
          </div>

          <div className="playa-dusk-panel relative flex flex-col rounded-2xl p-8 text-[var(--playa-alkali)] shadow-2xl">
            <h2 className="playa-display font-semibold text-2xl">Growing camps</h2>
            <p className="mt-1 text-[var(--playa-alkali)]/75 text-sm">For camps past 25 people</p>
            <ul className="mt-6 flex-1 space-y-3">
              {GROWING_FEATURES.map((feature) => (
                <li key={feature} className="flex items-start gap-3">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="mt-0.5 h-5 w-5 shrink-0 text-[var(--playa-ember)]"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  <span className="text-[var(--playa-alkali)]/90 text-sm">{feature}</span>
                </li>
              ))}
            </ul>
            <a
              href="mailto:hello@playaos.app"
              className="mt-8 inline-flex items-center justify-center rounded-full bg-[var(--playa-ember)] px-6 py-3 font-semibold text-[var(--playa-night)] transition hover:bg-[var(--playa-alkali)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-ember)] focus-visible:outline-offset-2"
            >
              Talk to us
            </a>
          </div>
        </div>

        <p className="mx-auto mt-10 max-w-xl text-center text-[var(--playa-night)]/65 text-sm">
          Three people or three hundred, reach out and we will find something that works.{" "}
          <Link
            href="/features"
            className="font-medium text-[var(--playa-burnt-text)] underline-offset-2 hover:underline"
          >
            See everything PlayaOS does
          </Link>
          .
        </p>
      </section>

      <MarketingCta appUrl={appUrl} />
    </>
  );
}
