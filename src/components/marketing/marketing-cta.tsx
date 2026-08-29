import Link from "next/link";

import { getMarketingLoginUrl } from "@/lib/marketing/app-url";

export function MarketingCta() {
  const loginUrl = getMarketingLoginUrl();
  return (
    <section className="playa-band-night px-4 py-20 lg:px-8 lg:py-24">
      <div className="mx-auto max-w-4xl">
        <div className="playa-grain playa-dusk-panel relative overflow-hidden rounded-3xl px-8 py-16 text-center shadow-2xl">
          <h2 className="playa-display font-semibold text-3xl text-[var(--playa-alkali)] sm:text-4xl">
            The gift is ready when you are.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-[var(--playa-alkali)]/85 text-lg">
            Give your camp a free portal, or take the free playa tools into ChatGPT and Claude. Either way, it costs
            nothing.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-4 sm:flex-row">
            <a
              href={loginUrl}
              className="inline-flex w-full items-center justify-center rounded-full bg-[var(--playa-ember)] px-8 py-3.5 font-semibold text-[var(--playa-night)] shadow-lg transition hover:bg-[var(--playa-alkali)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-ember)] focus-visible:outline-offset-2 sm:w-auto"
            >
              Get your camp's free portal
            </a>
            <Link
              href="/ai"
              className="inline-flex w-full items-center justify-center rounded-full border border-[var(--playa-alkali)]/40 px-8 py-3.5 font-semibold text-[var(--playa-alkali)] transition hover:border-[var(--playa-alkali)]/70 hover:bg-[var(--playa-alkali)]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-alkali)] focus-visible:outline-offset-2 sm:w-auto"
            >
              Join the AI beta
            </Link>
          </div>
          <p className="mt-6 text-[var(--playa-alkali)]/70 text-sm">
            Building your camp's site yourself? The{" "}
            <Link
              href="/developers"
              className="font-medium text-[var(--playa-ember)] underline-offset-2 hover:underline"
            >
              API, SDKs, and UI kit
            </Link>{" "}
            are part of the gift too.
          </p>
        </div>
      </div>
    </section>
  );
}
