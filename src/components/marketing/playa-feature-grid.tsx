export interface PlayaFeature {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  /** Optional heroicon-style SVG path. */
  readonly icon?: string;
}

export interface PlayaFeatureGridProps {
  readonly eyebrow?: string;
  readonly heading: string;
  readonly intro?: string;
  readonly features: ReadonlyArray<PlayaFeature>;
}

export function PlayaFeatureGrid({ eyebrow, heading, intro, features }: PlayaFeatureGridProps) {
  return (
    <section className="playa-band-sand px-4 py-20 lg:px-8 lg:py-28">
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto max-w-2xl text-center">
          {eyebrow ? (
            <p className="font-semibold text-[var(--playa-burnt-text)] text-sm uppercase tracking-[0.2em]">{eyebrow}</p>
          ) : null}
          <h2 className="playa-display mt-3 font-semibold text-3xl text-[var(--playa-night)] sm:text-4xl">{heading}</h2>
          {intro ? <p className="mt-4 text-[var(--playa-night)]/70 text-lg">{intro}</p> : null}
        </div>

        <div className="mt-14 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => (
            <div key={feature.id} className="playa-card-sand rounded-2xl p-6 transition hover:-translate-y-0.5">
              {feature.icon ? (
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--playa-burnt)]/12 text-[var(--playa-burnt)]">
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    className="h-6 w-6"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    aria-hidden="true"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d={feature.icon} />
                  </svg>
                </div>
              ) : null}
              <h3 className="mt-4 font-semibold text-[var(--playa-night)] text-lg">{feature.title}</h3>
              <p className="mt-2 text-[var(--playa-night)]/70 text-sm leading-relaxed">{feature.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
