import Link from "next/link";

import { getMarketingLoginUrl } from "@/lib/marketing/app-url";

export function MarketingCta() {
  const loginUrl = getMarketingLoginUrl();
  return (
    <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-24">
      <div className="mx-auto max-w-4xl">
        <div className="playa-grain playa-dusk-panel relative overflow-hidden rounded-3xl px-8 py-16 text-center shadow-2xl">
          <h2 className="playa-display font-semibold text-3xl text-[var(--playa-alkali)] sm:text-4xl">
            Ready for the next burn?
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-[var(--playa-alkali)]/85 text-lg">
            Get your camp off the spreadsheet and into one place. Set it up in an afternoon, well before build week.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <a
              href={loginUrl}
              className="inline-flex w-full items-center justify-center rounded-full bg-[var(--playa-ember)] px-8 py-3.5 font-semibold text-[var(--playa-night)] shadow-lg transition hover:bg-[var(--playa-alkali)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-ember)] focus-visible:outline-offset-2 sm:w-auto"
            >
              Start free
            </a>
            <Link
              href="/features"
              className="inline-flex w-full items-center justify-center rounded-full border border-[var(--playa-alkali)]/40 px-8 py-3.5 font-semibold text-[var(--playa-alkali)] transition hover:border-[var(--playa-alkali)]/70 hover:bg-[var(--playa-alkali)]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-alkali)] focus-visible:outline-offset-2 sm:w-auto"
            >
              See features
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
