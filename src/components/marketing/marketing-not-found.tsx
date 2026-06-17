import Link from "next/link";

export function MarketingNotFound() {
  return (
    <section className="flex min-h-[60vh] items-center justify-center px-4 py-20">
      <div className="text-center">
        <p className="playa-display font-bold text-7xl text-[var(--playa-burnt)]">404</p>
        <h1 className="playa-display mt-4 font-semibold text-2xl text-[var(--playa-night)] sm:text-3xl">
          Lost on the playa
        </h1>
        <p className="mt-3 text-[var(--playa-night)]/70">This page does not exist or has been moved.</p>
        <Link
          href="/"
          className="mt-8 inline-flex items-center justify-center rounded-full bg-[var(--playa-ember)] px-6 py-3 font-semibold text-[var(--playa-night)] transition hover:bg-[var(--playa-glow)]"
        >
          Back to home
        </Link>
      </div>
    </section>
  );
}
