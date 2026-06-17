import { FEATURE_SECTIONS } from "@/components/marketing/features-content";
import { MarketingCta } from "@/components/marketing/marketing-cta";
import { PlayaFeatureGrid } from "@/components/marketing/playa-feature-grid";
import { PlayaHero } from "@/components/marketing/playa-hero";
import { getMarketingAppUrl } from "@/lib/marketing/app-url";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "Camp operations for Burning Man theme camps",
  "PlayaOS runs roster, applications, dues, shelter, and shifts for Burning Man theme camps and regional burns. Get your crew to the playa without the spreadsheet sprawl.",
);

const LIFECYCLE = ["Apply", "Vibe check", "Approve", "Dues", "Shelter", "Shifts", "Arrival", "Strike"] as const;

export default function MarketingHomePage() {
  const appUrl = getMarketingAppUrl();

  return (
    <>
      <PlayaHero
        eyebrow="Built for camp leads"
        title={
          <>
            The operating system for Burning Man <span className="playa-ink-ember">theme camps</span>.
          </>
        }
        subtitle="From the first vibe check to the final MOOP sweep, PlayaOS runs your roster, dues, shelter, and shifts for theme camps at Black Rock City and regional burns. Spend less of the year in spreadsheets and more of it building something people remember."
        primaryCta={{ label: "Start free", href: `${appUrl}/login` }}
        secondaryCta={{ label: "See pricing", href: "/pricing" }}
      />

      {/* Name the enemy */}
      <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-3xl text-center">
          <h2 className="playa-display font-semibold text-3xl text-[var(--playa-alkali)] sm:text-4xl">
            You did not sign up to run a help desk.
          </h2>
          <p className="mt-6 text-[var(--playa-alkali)]/75 text-lg leading-relaxed">
            Right now your camp probably lives in a spreadsheet, a Venmo thread, and a group chat that is 400 messages
            deep. Things get missed. People fall through the cracks. The same two leads burn out every year.
          </p>
          <p className="mt-4 text-[var(--playa-alkali)]/75 text-lg leading-relaxed">
            PlayaOS keeps applications, dues, shelter, and shifts in one place, so the work is shared and the load stops
            landing on you.
          </p>

          <ol className="mt-10 flex flex-wrap items-center justify-center gap-2">
            {LIFECYCLE.map((step, index) => (
              <li key={step} className="flex items-center gap-2">
                <span className="rounded-full border border-[var(--playa-ember)]/25 bg-[var(--playa-night-deep)] px-4 py-1.5 font-medium text-[var(--playa-alkali)]/85 text-sm">
                  {step}
                </span>
                {index < LIFECYCLE.length - 1 ? (
                  <span aria-hidden="true" className="text-[var(--playa-ember)]/50">
                    &rarr;
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      </section>

      <PlayaFeatureGrid
        eyebrow="From build week to strike"
        heading="Run the whole camp from one place"
        intro="Roster, applications, dues, shelter, shifts, and kitchen: the parts of camp that eat your off-season."
        features={FEATURE_SECTIONS.map((section) => ({
          id: section.title,
          title: section.title,
          body: section.description,
          icon: section.icon,
        }))}
      />

      {/* Decommodification trust line */}
      <section className="playa-band-sand px-4 pb-20 lg:px-8 lg:pb-24">
        <div className="mx-auto max-w-2xl text-center">
          <p className="playa-display text-[var(--playa-night)]/80 text-xl leading-relaxed sm:text-2xl">
            Black Rock City is a decommodified zone. PlayaOS is a default-world tool for the off-playa logistics, so the
            hours you save go back into the gift, not into more admin.
          </p>
        </div>
      </section>

      <MarketingCta appUrl={appUrl} />
    </>
  );
}
