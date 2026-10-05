import { FEATURE_SECTIONS } from "@/components/marketing/features-content";
import { MarketingCta } from "@/components/marketing/marketing-cta";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "Burning Man Theme Camp Management Features",
  "See how PlayaOS helps Burning Man theme camp leads manage rosters, applications, dues, shelters, shifts, and kitchen operations in one free portal.",
);

export default function FeaturesPage() {
  return (
    <>
      <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-3xl text-center">
          <p className="font-semibold text-[var(--playa-ember)] text-sm uppercase tracking-[0.2em]">
            Build week to strike
          </p>
          <h1 className="playa-display mt-4 font-semibold text-4xl text-[var(--playa-alkali)] sm:text-5xl">
            From the first application to the final MOOP sweep
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-[var(--playa-alkali)]/75 text-lg">
            PlayaOS is free camp management software for Burning Man theme camps. Manage member rosters, applications,
            dues, shelter assignments, shifts, and kitchen operations in one branded portal. Every feature is included
            for camps of any size, with no paid tiers or member caps.
          </p>
        </div>
      </section>

      <section className="playa-band-sand px-4 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-6xl space-y-24">
          {FEATURE_SECTIONS.map((section, index) => (
            <div
              key={section.title}
              className={`flex flex-col items-center gap-12 lg:flex-row ${index % 2 === 1 ? "lg:flex-row-reverse" : ""}`}
            >
              <div className="flex w-full items-center justify-center lg:w-5/12">
                <div className="playa-glow flex h-44 w-44 items-center justify-center rounded-3xl bg-[var(--playa-burnt)]/10">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-20 w-20 text-[var(--playa-burnt)]"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth="1"
                    aria-hidden="true"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d={section.icon} />
                  </svg>
                </div>
              </div>

              <div className="w-full lg:w-7/12">
                <h2 className="playa-display font-semibold text-2xl text-[var(--playa-night)] sm:text-3xl">
                  {section.title}
                </h2>
                <p className="mt-3 text-[var(--playa-night)]/70">{section.description}</p>
                <ul className="mt-6 space-y-3">
                  {section.details.map((detail) => (
                    <li key={detail} className="flex items-start gap-3">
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
                      <span className="text-[var(--playa-night)]/80 text-sm">{detail}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
      </section>

      <MarketingCta />
    </>
  );
}
