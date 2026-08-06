import Link from "next/link";

import { MarketingCta } from "@/components/marketing/marketing-cta";
import { getMarketingLoginUrl } from "@/lib/marketing/app-url";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "Pricing",
  "PlayaOS is free. Every feature, every camp size, no per-person charge and no member cap.",
);

/**
 * Describes what `PLANS` in `@playa-os/db` actually provides (PLA-1045).
 *
 * This page previously advertised a 25-member cap on a "Free" tier and a paid "Growing camps"
 * tier gating dues, kitchen ops and support. None of that exists: all three plan tiers are
 * identical — `priceMonthly: 0`, `POSITIVE_INFINITY` for members/admins/camps/broadcasts, and
 * the same `memberPortal` / `customDomain` / `campScopedMarketplace` flags. The product became
 * free in #1424 and this page was never updated, so it sold caps and tiers the code has no
 * notion of, while the signed-in billing page told the same user everything was included at no
 * cost.
 *
 * Keep this list in step with `packages/db/src/plans.ts`. A real paid tier needs feature gates
 * in `plan-limits.ts` before it is advertised here.
 */
const INCLUDED = [
  "Unlimited members, admins, and camps",
  "Roster, member profiles, and applications",
  "Shelter assignments and shift scheduling",
  "Online dues through Givebutter",
  "Kitchen ops and AI briefings",
  "Camp-scoped marketplace and custom domain",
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
  const loginUrl = getMarketingLoginUrl();

  return (
    <>
      <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-3xl text-center">
          <p className="font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-[0.2em]">Pricing</p>
          <h1 className="playa-display mt-4 font-semibold text-4xl text-[var(--playa-alkali)] sm:text-5xl">
            PlayaOS is free
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-[var(--playa-alkali)]/75 text-lg">
            Every feature, for every camp, at no cost. Ten people or three hundred — there is no member cap, no
            per-person charge, and nothing held back behind a higher tier.
          </p>
        </div>
      </section>

      <section className="playa-band-sand px-4 py-20 lg:px-8 lg:py-24">
        <div className="mx-auto max-w-2xl">
          <div className="playa-card-sand flex flex-col rounded-2xl p-8">
            <h2 className="playa-display font-semibold text-2xl text-[var(--playa-night)]">Everything, included</h2>
            <p className="mt-1 text-[var(--playa-night)]/70 text-sm">For camps of any size</p>
            <ul className="mt-6 flex-1 space-y-3">
              {INCLUDED.map((feature) => (
                <li key={feature} className="flex items-start gap-3">
                  <PlanCheck />
                  <span className="text-[var(--playa-night)]/80 text-sm">{feature}</span>
                </li>
              ))}
            </ul>
            <a
              href={loginUrl}
              className="mt-8 inline-flex items-center justify-center rounded-full bg-[var(--playa-burnt)] px-6 py-3 font-semibold text-[var(--playa-alkali)] transition hover:bg-[var(--playa-night)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-burnt)] focus-visible:outline-offset-2"
            >
              Start free
            </a>
          </div>
        </div>

        <p className="mx-auto mt-10 max-w-xl text-center text-[var(--playa-night)]/65 text-sm">
          Setting up a camp and want a hand?{" "}
          <a
            href="mailto:hello@playaos.app"
            className="font-medium text-[var(--playa-burnt-text)] underline-offset-2 hover:underline"
          >
            Talk to us
          </a>
          , or{" "}
          <Link
            href="/features"
            className="font-medium text-[var(--playa-burnt-text)] underline-offset-2 hover:underline"
          >
            see everything PlayaOS does
          </Link>
          .
        </p>
      </section>

      <MarketingCta />
    </>
  );
}
