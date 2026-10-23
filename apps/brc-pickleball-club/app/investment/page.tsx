import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Check, SectionEyebrow } from "../_components/ui";

const CROWDED_URL =
  "https://collect.bankingcrowded.com/collection/c5494210-057c-4c35-8d4e-d3fb53588b19";

export const metadata: Metadata = {
  title: "Camp investment",
  description:
    "What it costs to camp with Black Rock City Pickleball Club, and how to contribute beyond dues. Member fee, RV slot, and donations toward bar, art, and shared gear.",
  alternates: {
    canonical: "/investment",
  },
};

const ORGANIZER_EMAIL = "info@example.org";

export default function InvestmentPage() {
  return (
    <>
      <PageIntro />
      <Tiers />
      <Donations />
      <BackToApply />
    </>
  );
}

function PageIntro() {
  return (
    <section className="border-b border-court/10 py-16 sm:py-20">
      <div className="mx-auto max-w-4xl px-5 sm:px-8">
        <p className="mb-3 text-sm text-dust">
          <Link
            href="/"
            className="hover:text-court transition-colors duration-200"
          >
            ← Back to camp
          </Link>
        </p>
        <SectionEyebrow>Camp investment</SectionEyebrow>
        <h1 className="mt-3 font-display text-5xl leading-tight text-court-dark sm:text-6xl">
          What it takes to be&nbsp;in.
        </h1>
        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-court-dark/80">
          We call it investment, not dues — this is something we&apos;re
          funding into existence together. Membership covers the full camp
          infrastructure. RV slots are an optional add-on with their own
          fee. We walk through the numbers on the interview call once
          you&apos;re shortlisted.
        </p>
      </div>
    </section>
  );
}

function Tiers() {
  return (
    <section className="py-16 sm:py-20">
      <div className="mx-auto max-w-3xl px-5 sm:px-8">
        <div className="rounded-xl border border-court ring-1 ring-court/30 bg-cream p-7 shadow-sm sm:p-9">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xl uppercase tracking-wide text-court-dark">
              Membership
            </h3>
            <span className="rounded-full bg-sunset/15 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider text-sunset-hover">
              Limited
            </span>
          </div>
          <p className="mt-4 text-court-dark/85">
            Roster cap ~50. What being a member gets you:
          </p>
          <ul role="list" className="mt-5 space-y-2.5">
            {[
              "Court access all week",
              "Bar + picklebacks",
              "Shared kitchen, fridges, prep",
              "Showers + gray water",
              "Camp portos",
              "Generator power for shared space",
              "Shade structures",
            ].map((item) => (
              <li
                key={item}
                className="flex items-start gap-2.5 text-sm text-court-dark/85"
              >
                <Check className="mt-0.5 h-4 w-4 flex-none text-court" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <p className="mt-6 border-t border-court/15 pt-4 text-xs text-dust">
            Bring your own meals.
          </p>

          <div className="mt-6 border-t border-court/15 pt-5">
            <h4 className="font-display text-sm uppercase tracking-wider text-court">
              RV slots (optional add-on)
            </h4>
            <p className="mt-2 text-sm leading-relaxed text-court-dark/85">
              A marked spot on the camp footprint with shore power and
              gray-water hookup. Limited slots — flag it on your application
              if you want one. RV slots carry their own fee on top of
              membership.
            </p>
          </div>

          <p className="mt-6 border-t border-court/15 pt-4 text-xs text-dust">
            Dues are discussed individually on the interview call once
            you&apos;re shortlisted.
          </p>
        </div>

        <div className="mt-10 rounded-xl border border-court/15 bg-cream p-6 sm:p-8">
          <h3 className="font-display text-sm uppercase tracking-wider text-court">
            Founding members
          </h3>
          <p className="mt-3 text-court-dark/85 leading-relaxed">
            We&apos;re capping the roster at about fifty. Small enough that
            you&apos;ll know everyone by Wednesday, and what you bring
            actually moves the camp. Founding members get first dibs on the
            2027 roster.
          </p>
        </div>

        <div className="mt-6 rounded-xl border border-court/15 bg-linen-deep/50 p-6 sm:p-8">
          <h3 className="font-display text-sm uppercase tracking-wider text-court">
            Where the money goes
          </h3>
          <p className="mt-3 text-court-dark/85 leading-relaxed">
            Roughly: half of dues covers built infrastructure (shade,
            kitchen, court, year-round storage). The other half is
            consumables (generators for the camp and shiftpods, fuel, water,
            ice, propane, MOOP supplies, showers, gray-water service,
            portos) plus a week of picklebacks at the bar. RV fees cover RV
            power, RV water, RV gray-water service, and the cost of holding
            a marked slot in the camp footprint.
          </p>
          <p className="mt-3 text-sm text-dust">
            We&apos;ll publish a clean post-burn financial summary so members
            can see exactly where it went.
          </p>
        </div>
      </div>
    </section>
  );
}

function Donations() {
  return (
    <section className="border-t border-court/10 bg-linen-deep/60 py-20 sm:py-24">
      <div className="mx-auto max-w-4xl px-5 sm:px-8">
        <SectionEyebrow>Beyond the line item</SectionEyebrow>
        <h2 className="mt-3 font-display text-4xl leading-tight text-court-dark sm:text-5xl">
          Pitch in beyond dues.
        </h2>

        <div className="mt-9 flex flex-col gap-4 sm:flex-row sm:items-center">
          <a
            href={CROWDED_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="cursor-pointer inline-flex items-center justify-center gap-2 rounded-md bg-sunset px-7 py-3.5 text-base font-semibold text-cream shadow-sm hover:bg-sunset-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-sunset focus-visible:ring-offset-2 focus-visible:ring-offset-linen transition-colors duration-200"
          >
            Contribute via Crowded
            <ArrowRight className="h-4 w-4" />
          </a>
          <p className="text-sm text-dust">
            Or just email{" "}
            <a
              href={`mailto:${ORGANIZER_EMAIL}`}
              className="text-court underline-offset-2 hover:underline"
            >
              {ORGANIZER_EMAIL}
            </a>
            .
          </p>
        </div>

        <p className="mt-12 text-sm text-dust">
          We don&apos;t publish donor names. Burner culture, plus we&apos;d
          rather thank you in person at the bar.
        </p>
      </div>
    </section>
  );
}

function BackToApply() {
  return (
    <section className="py-16 sm:py-20">
      <div className="mx-auto max-w-3xl px-5 text-center sm:px-8">
        <h2 className="font-display text-3xl leading-tight text-court-dark sm:text-4xl">
          Ready to apply?
        </h2>
        <p className="mt-3 text-court-dark/75">
          Five-minute form. No commitment. We reply within a week.
        </p>
        <Link
          href="/#apply"
          className="mt-6 cursor-pointer inline-flex items-center justify-center gap-2 rounded-md bg-sunset px-7 py-3.5 text-base font-semibold text-cream shadow-sm hover:bg-sunset-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-sunset focus-visible:ring-offset-2 focus-visible:ring-offset-linen transition-colors duration-200"
        >
          Apply to camp
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}
