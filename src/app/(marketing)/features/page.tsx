import Link from "next/link";

import { FEATURE_SECTIONS } from "@/components/marketing/features-content";
import { MarketingCta } from "@/components/marketing/marketing-cta";
import { marketingMetadata } from "@/lib/marketing/metadata";

export const metadata = marketingMetadata(
  "Burning Man Theme Camp Management Features",
  "Explore the full PlayaOS feature set: camp rosters, applications, dues, site planning, shifts, kitchen operations, packing, playa tools, AI, and developer APIs — open source (AGPL-3.0) and self-hostable.",
);

const FEATURE_INVENTORY = [
  {
    area: "Branded camp portal",
    details: "A home for your camp, with a custom domain, member access, and camp-specific settings.",
    audience: "Camp leads and members",
  },
  {
    area: "Roster & member records",
    details:
      "Profiles, roles, contact and emergency details, dietary needs, ticket status, and year-over-year history.",
    audience: "Camp leads and members",
  },
  {
    area: "Applications & onboarding",
    details:
      "Custom application and onboarding questions, applicant review, interview notes, approvals, and waitlists.",
    audience: "Camp leads and applicants",
  },
  {
    area: "Camp dues & finances",
    details: "Dues tiers, early-bird pricing, discounts, scholarships, online Givebutter payments, and payment status.",
    audience: "Camp leads and members",
  },
  {
    area: "Site plan & shelter",
    details: "Map the camp footprint, assign shelters and roommates, and track capacity and RV power.",
    audience: "Camp leads and members",
  },
  {
    area: "Shifts & attendance",
    details: "Schedule recurring work, let members sign up, balance assignments, check people in, and send reminders.",
    audience: "Camp leads and members",
  },
  {
    area: "Kitchen & meals",
    details:
      "Plan meals, track dietary needs and allergies, coordinate kitchen shifts, and prepare shopping lists and briefings.",
    audience: "Camp leads and members",
  },
  {
    area: "Tasks & meetings",
    details:
      "Plan camp work by phase, assign owners and dates, track progress, schedule meetings, collect RSVPs, and give members personal readiness checklists.",
    audience: "Camp leads and members",
  },
  {
    area: "Bike fleet",
    details: "Track camp-owned bikes, member checkouts, and returns.",
    audience: "Camp leads and members",
  },
  {
    area: "Documents & waivers",
    details: "Share camp documents and collect and track member signatures on required forms and waivers.",
    audience: "Camp leads and members",
  },
  {
    area: "Calendar & readiness",
    details: "Coordinate camp events and check readiness, meal, and operational reports as the burn approaches.",
    audience: "Camp leads",
  },
  {
    area: "Member updates",
    details: "Keep up with in-app notifications about shifts, dues, and other camp activity.",
    audience: "Camp leads and members",
  },
  {
    area: "Packing & containers",
    details:
      "Use the shared packing list, add personal gear, track what is packed or camp-provided, and sort items into totes.",
    audience: "Members and individual burners",
  },
  {
    area: "Burner discovery tools",
    details: "Browse playa events and art, find camps in the public directory, and use the community marketplace.",
    audience: "Every burner",
  },
  {
    area: "AI assistants",
    details:
      "Connect supported assistants over MCP to search playa information, manage packing, and access camp data your account can see.",
    audience: "Members and individual burners",
  },
  {
    area: "APIs, SDKs & embeds",
    details: "Build on the REST API and TypeScript SDK, or embed camp forms, calendars, and listings on your own site.",
    audience: "Camps and developers",
  },
] as const;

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
            PlayaOS is open-source camp management software for Burning Man theme camps. Manage member rosters,
            applications, dues, shelter assignments, shifts, and kitchen operations in one branded portal. Every feature
            is included for camps of any size, with no member caps.
          </p>
        </div>
      </section>

      <section className="playa-band-sand px-4 pb-12 lg:px-8" aria-labelledby="feature-inventory-title">
        <div className="mx-auto max-w-6xl">
          <div className="mx-auto max-w-3xl text-center">
            <h2
              className="playa-display font-semibold text-3xl text-[var(--playa-night)] sm:text-4xl"
              id="feature-inventory-title"
            >
              The full PlayaOS feature set
            </h2>
            <p className="mx-auto mt-4 max-w-2xl text-[var(--playa-night)]/70">
              One camp portal for the work of running a theme camp, plus free tools for individual burners and builders.
              Every camp feature is included, whatever your camp size.
            </p>
          </div>

          <div className="playa-card-sand mt-10 overflow-x-auto rounded-2xl border border-[var(--playa-night)]/10">
            <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
              <caption className="sr-only">PlayaOS feature areas, what each covers, and who uses the tools</caption>
              <thead>
                <tr className="border-[var(--playa-night)]/10 border-b bg-[var(--playa-night)]/[0.03]">
                  <th scope="col" className="w-1/5 px-5 py-4 font-semibold text-[var(--playa-night)]">
                    Feature area
                  </th>
                  <th scope="col" className="px-5 py-4 font-semibold text-[var(--playa-night)]">
                    What it covers
                  </th>
                  <th scope="col" className="w-1/5 px-5 py-4 font-semibold text-[var(--playa-night)]">
                    Who uses it
                  </th>
                </tr>
              </thead>
              <tbody>
                {FEATURE_INVENTORY.map((feature) => (
                  <tr key={feature.area} className="border-[var(--playa-night)]/10 border-b last:border-0">
                    <th scope="row" className="px-5 py-4 align-top font-semibold text-[var(--playa-night)]">
                      {feature.area}
                    </th>
                    <td className="px-5 py-4 text-[var(--playa-night)]/75 leading-relaxed">{feature.details}</td>
                    <td className="px-5 py-4 align-top text-[var(--playa-night)]/65">{feature.audience}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-5 text-center text-[var(--playa-night)]/60 text-sm">
            Camp dues are different from personal expense splitting: PlayaOS collects camp dues through Givebutter; it
            doesn&apos;t track Venmo or Zelle balances between friends. See the{" "}
            <Link href="/faq" className="underline">
              FAQ
            </Link>{" "}
            for details.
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

      <section className="playa-band-sand px-4 pb-20 lg:px-8 lg:pb-28">
        <div className="mx-auto max-w-3xl text-center">
          <h2 className="playa-display font-semibold text-2xl text-[var(--playa-night)] sm:text-3xl">
            Questions about fit or how it works?
          </h2>
          <p className="mt-3 text-[var(--playa-night)]/70">
            The FAQ explains what PlayaOS covers, where it differs from chat and expense-splitting tools, and how camps
            can use their own website.
          </p>
          <Link
            href="/faq"
            className="mt-6 inline-flex items-center justify-center rounded-full border border-[var(--playa-night)]/25 px-6 py-3 font-semibold text-[var(--playa-night)] transition hover:bg-[var(--playa-night)]/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-burnt)] focus-visible:outline-offset-2"
          >
            Read the PlayaOS FAQ
          </Link>
        </div>
      </section>

      <MarketingCta />
    </>
  );
}
