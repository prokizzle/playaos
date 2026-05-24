import { FEATURE_SECTIONS } from "@/components/marketing/features-content";
import { MarketingCta } from "@/components/marketing/marketing-cta";
import { getMarketingAppUrl } from "@/lib/marketing/app-url";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "Features - PlayaOS",
  "Explore all the features PlayaOS offers for camp management: members, applications, shelters, shifts, payments, and kitchen operations.",
);

export default function FeaturesPage() {
  const appUrl = getMarketingAppUrl();

  return (
    <>
      <section className="px-4 py-20 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="mb-20 text-center">
            <h1 className="font-bold text-4xl sm:text-5xl">Built for every aspect of camp life</h1>
            <p className="mx-auto mt-4 max-w-2xl text-base-content/70 text-lg">
              PlayaOS covers the full lifecycle of camp operations, from accepting your first applicant to packing up
              after the event.
            </p>
          </div>

          <div className="space-y-24">
            {FEATURE_SECTIONS.map((section, index) => (
              <div
                key={section.title}
                className={`flex flex-col items-center gap-12 lg:flex-row ${index % 2 === 1 ? "lg:flex-row-reverse" : ""}`}
              >
                <div className="flex w-full items-center justify-center lg:w-5/12">
                  <div className="flex h-48 w-48 items-center justify-center rounded-3xl bg-primary/10">
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-24 w-24 text-primary"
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
                  <h2 className="font-bold text-2xl sm:text-3xl">{section.title}</h2>
                  <p className="mt-3 text-base-content/70">{section.description}</p>
                  <ul className="mt-6 space-y-3">
                    {section.details.map((detail) => (
                      <li key={detail} className="flex items-start gap-3">
                        <svg
                          xmlns="http://www.w3.org/2000/svg"
                          className="mt-0.5 h-5 w-5 shrink-0 text-success"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth="2"
                          aria-hidden="true"
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                        <span className="text-sm">{detail}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <MarketingCta appUrl={appUrl} />
    </>
  );
}
