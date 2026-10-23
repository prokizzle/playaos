import Link from "next/link";
import type { Metadata } from "next";
import { InterestForm } from "./_components/InterestForm";
import { FormErrorBoundary } from "./_components/FormErrorBoundary";
import { ArrowRight, SectionEyebrow, Stat } from "./_components/ui";
import type { ReactNode } from "react";

export const metadata: Metadata = {
  alternates: {
    canonical: "/",
  },
};

const AMENITIES: { title: string; body: string; icon: ReactNode }[] = [
  {
    title: "Full pickleball court",
    body: "Regulation-size, built on the playa. Paddles and balls available. Open play and friendly tournaments.",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="3" y="6" width="18" height="12" rx="1" />
        <line x1="12" y1="6" x2="12" y2="18" />
        <line x1="3" y1="9" x2="21" y2="9" />
        <line x1="3" y1="15" x2="21" y2="15" />
      </svg>
    ),
  },
  {
    title: "Bar w/ picklebacks",
    body: "Whiskey + pickle brine, served all week. Open camp, not gifting limited — bring your cup.",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 4h14l-2 6a5 5 0 01-10 0L5 4z" />
        <line x1="12" y1="14" x2="12" y2="20" />
        <line x1="8" y1="20" x2="16" y2="20" />
      </svg>
    ),
  },
  {
    title: "Shade structures",
    body: "Shade over the lounge, bar, dining, and where you sleep — tent or shiftpod. Built to take the wind.",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 3v2" />
        <path d="M3 11a9 9 0 0118 0H3z" />
        <path d="M12 11v8" />
        <path d="M9 20a3 3 0 003 0" />
      </svg>
    ),
  },
  {
    title: "Showers",
    body: "Outdoor showers with gray-water containment. Stay reasonably presentable.",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 3c-3 4-5 6-5 9a5 5 0 0010 0c0-3-2-5-5-9z" />
      </svg>
    ),
  },
  {
    title: "Camp portos",
    body: "Serviced regularly. No event-line walks at 3am.",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="6" y="3" width="12" height="18" rx="1" />
        <line x1="10" y1="14" x2="10" y2="15" />
        <path d="M9 7h6" />
      </svg>
    ),
  },
  {
    title: "Generator power",
    body: "Camp-wide grid powers the bar, kitchen, and shared spaces — and your tent, if you want to plug in.",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
      </svg>
    ),
  },
  {
    title: "Shared kitchen",
    body: "Stoves, prep space, fridges, dish station. Meals are BYO — the kitchen is yours.",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 10h16v8a2 2 0 01-2 2H6a2 2 0 01-2-2v-8z" />
        <path d="M7 10V6a2 2 0 012-2h6a2 2 0 012 2v4" />
        <line x1="10" y1="14" x2="10" y2="18" />
        <line x1="14" y1="14" x2="14" y2="18" />
      </svg>
    ),
  },
  {
    title: "Camp bikes",
    body: "Small fleet of camp bikes — first come, first serve. Bring your own for guaranteed wheels.",
    icon: (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="6" cy="17" r="3" />
        <circle cx="18" cy="17" r="3" />
        <path d="M6 17l4-8h4l3 8" />
        <path d="M10 9h5" />
      </svg>
    ),
  },
];

const CITIES = ["Las Vegas", "Los Angeles", "San Francisco", "Austin"];

const FAQS: { q: string; a: string }[] = [
  {
    q: "What if I'm not good at pickleball?",
    a: "Skill level isn't the bar — we're picking for a mix. The roster will range from 'never picked up a paddle' to 4.5+. Want in? Apply.",
  },
  {
    q: "First-year camp — will the court actually be there?",
    a: "The founders have spent 10+ years running BRC camps and art cars. We know what holds up in a whiteout and what doesn't. The court is the whole point.",
  },
  {
    q: "What does the application screen for?",
    a: "Skill mix across the roster, who you'll camp with, and what you can bring. We want fifty people who'll actually like each other — not the first fifty to fill the form.",
  },
  {
    q: "When will I hear back?",
    a: "Within a week. We don't ghost.",
  },
  {
    q: "Do I need a Burning Man ticket?",
    a: "Yes. Burning Man tickets are separate from camp dues — you secure your own through the main sale or STEP. Once you're on the roster, campmates often help each other find tickets through the network, but the camp doesn't allocate them.",
  },
  {
    q: "Will I have shifts at camp?",
    a: "One mandatory shift per member during the burn — bar, kitchen, or wherever you fit. Strike on the last Sunday is also mandatory (everyone tears down together). Build week is optional.",
  },
  {
    q: "What if I don't have an RV?",
    a: "Tent or shared structure is fine — most members camp that way. Some campmates also split RV space; flag it on the form and we'll connect you.",
  },
  {
    q: "Can I bring a partner or friend?",
    a: "Yes, but each person applies separately. We need to know who's on the roster and what they bring.",
  },
];

const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map(({ q, a }) => ({
    "@type": "Question",
    name: q,
    acceptedAnswer: {
      "@type": "Answer",
      text: a,
    },
  })),
};

const howToJsonLd = {
  "@context": "https://schema.org",
  "@type": "HowTo",
  name: "How to apply to Black Rock City Pickleball Club for Burning Man 2026",
  description:
    "Steps to join Black Rock City Pickleball Club as a member for the 2026 Burning Man event.",
  totalTime: "P7D",
  step: [
    {
      "@type": "HowToStep",
      position: 1,
      name: "Submit the interest form",
      text: "Fill out the five-minute application form on brcpickleballclub.com. No commitment.",
      url: "https://brcpickleballclub.com/#apply",
    },
    {
      "@type": "HowToStep",
      position: 2,
      name: "Hear back from camp leadership",
      text: "Camp leadership reviews applications on a rolling basis and replies within a week.",
    },
    {
      "@type": "HowToStep",
      position: 3,
      name: "Walk through dues on the interview call",
      text: "Membership dues are discussed individually after acceptance. RV slots are an optional add-on with their own fee.",
    },
    {
      "@type": "HowToStep",
      position: 4,
      name: "Secure your Burning Man ticket",
      text: "Burning Man tickets are separate from camp dues. Get your own via the main sale or STEP.",
    },
    {
      "@type": "HowToStep",
      position: 5,
      name: "Show up and contribute",
      text: "Take one mandatory shift during the burn plus the mandatory Sunday strike. Build week is optional.",
    },
  ],
};

export default function Home() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(faqJsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(howToJsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <Hero />
      <Amenities />
      <Story />
      <InvestmentTeaser />
      <FAQ />
      <Apply />
    </>
  );
}

function Hero() {
  return (
    <section id="top" className="relative overflow-hidden">
      <CourtBackdrop />
      <div className="relative mx-auto max-w-6xl px-5 pt-16 pb-20 sm:px-8 sm:pt-24 sm:pb-28">
        <div className="max-w-3xl">
          <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-court/25 bg-cream/70 px-3 py-1 text-xs font-medium uppercase tracking-wider text-court">
            <span className="h-1.5 w-1.5 rounded-full bg-sunset" />
            First-year camp · 2026
          </p>
          <h1 className="font-display text-5xl leading-[1.05] tracking-tight text-court-dark sm:text-6xl md:text-7xl">
            Pickleball
            <br />
            on the&nbsp;playa.
          </h1>
          <p className="mt-6 max-w-2xl font-display text-2xl leading-snug text-court-dark sm:text-3xl">
            The only regulation-size pickleball court at Burning Man 2026.
          </p>
          <p className="mt-5 max-w-2xl text-lg leading-relaxed text-court-dark/80 sm:text-xl">
            A bar that slings picklebacks. Shade, showers, portos, kitchen,
            generator — and about fifty good people building something
            that&apos;s never been done out here.
          </p>
          <p className="mt-6 max-w-2xl text-sm leading-relaxed text-court-dark/65">
            <span className="font-semibold text-court-dark">
              At a glance:
            </span>{" "}
            First-year theme camp at Burning Man 2026 (Aug 30 – Sep 7, Black
            Rock City, NV). Roster cap ~50. Application-screened. Founders
            have 10+ years running BRC camps and art cars.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href="#apply"
              className="cursor-pointer inline-flex items-center justify-center gap-2 rounded-md bg-sunset px-7 py-3.5 text-base font-semibold text-cream shadow-sm hover:bg-sunset-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-sunset focus-visible:ring-offset-2 focus-visible:ring-offset-linen transition-colors duration-200"
            >
              Apply to camp
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/investment"
              className="cursor-pointer inline-flex items-center justify-center gap-2 rounded-md border border-court/30 bg-cream/60 px-7 py-3.5 text-base font-semibold text-court-dark hover:bg-cream hover:border-court/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-court focus-visible:ring-offset-2 focus-visible:ring-offset-linen transition-colors duration-200"
            >
              See the camp setup
            </Link>
          </div>
        </div>

        <dl className="mt-16 grid grid-cols-2 gap-x-6 gap-y-8 border-t border-court/15 pt-10 md:grid-cols-4">
          <Stat label="Members" value="~50" />
          <Stat label="Court" value="Regulation" />
          <Stat label="Cities" value="4" />
          <Stat label="RV slots" value="Limited" />
        </dl>

        <p className="mt-8 text-xs text-dust/80">
          Last updated <time dateTime="2026-05-14">2026-05-14</time>
        </p>
      </div>
    </section>
  );
}

function Amenities() {
  return (
    <section
      id="camp"
      className="border-t border-court/10 bg-linen-deep/60 py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="mb-12 max-w-2xl">
          <SectionEyebrow>What&apos;s at camp</SectionEyebrow>
          <h2 className="mt-3 font-display text-4xl leading-tight text-court-dark sm:text-5xl">
            Built for week-long pickleball, not survival mode.
          </h2>
          <p className="mt-4 text-lg text-court-dark/75">
            You came to play, not to fight your camp. We handle the
            infrastructure so you can focus on the court — and everything else
            the playa is for.
          </p>
        </div>

        <ul
          role="list"
          className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-court/15 bg-court/15 sm:grid-cols-2 lg:grid-cols-4"
        >
          {AMENITIES.map((a) => (
            <li
              key={a.title}
              className="flex flex-col bg-cream p-6 transition-colors duration-200 hover:bg-linen"
            >
              <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-lg bg-court/10 text-court">
                <span className="block h-6 w-6">{a.icon}</span>
              </div>
              <h3 className="font-display text-base uppercase tracking-wide text-court-dark">
                {a.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-court-dark/75">
                {a.body}
              </p>
            </li>
          ))}
        </ul>

        <p className="mt-6 text-sm text-dust">
          Meals are BYO. Bring a cooler, a meal plan, or buddy up with
          campmates — the kitchen is yours.
        </p>
      </div>
    </section>
  );
}

function Story() {
  return (
    <section id="story" className="py-20 sm:py-24">
      <div className="mx-auto max-w-6xl px-5 sm:px-8">
        <div className="grid gap-12 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <SectionEyebrow>Who&apos;s running this</SectionEyebrow>
            <h2 className="mt-3 font-display text-4xl leading-tight text-court-dark sm:text-5xl">
              First-year camp.
              <br />
              <span className="text-court">Not first-year burners.</span>
            </h2>
            <div className="mt-6 space-y-5 text-lg leading-relaxed text-court-dark/80">
              <p>
                The founders have spent 10+ years in BRC running camps and
                pushing art cars. We know how the playa breaks plans, what
                infrastructure actually holds up in a whiteout, and how to
                build a camp where the vibe is set on day one.
              </p>
              <p>
                What we hadn&apos;t built yet was a court worth playing on.
                That&apos;s what this is.
              </p>
              <p>
                <span className="font-display text-court">
                  Founding members
                </span>{" "}
                shape year one — and get first dibs on the 2027 roster.
              </p>
            </div>
          </div>

          <aside className="lg:col-span-2">
            <div className="rounded-xl border border-court/20 bg-cream p-6 sm:p-8">
              <p className="font-display text-sm uppercase tracking-wider text-court">
                Members from
              </p>
              <ul className="mt-4 flex flex-wrap gap-2">
                {CITIES.map((city) => (
                  <li
                    key={city}
                    className="rounded-full border border-court/25 bg-linen px-3.5 py-1.5 text-sm font-medium text-court-dark"
                  >
                    {city}
                  </li>
                ))}
                <li className="rounded-full border border-dashed border-court/30 bg-transparent px-3.5 py-1.5 text-sm font-medium text-dust">
                  + you?
                </li>
              </ul>
              <p className="mt-6 text-sm leading-relaxed text-court-dark/75">
                We&apos;re building a roster of about fifty across these
                regional pickleball scenes. Mid-week meet-ups before the
                burn, group-buy logistics, real friendships off the playa.
              </p>
            </div>
          </aside>
        </div>

        <div className="mt-12 flex flex-col gap-3 sm:mt-14 sm:flex-row sm:items-center">
          <Link
            href="#apply"
            className="cursor-pointer inline-flex items-center justify-center gap-2 rounded-md bg-sunset px-7 py-3.5 text-base font-semibold text-cream shadow-sm hover:bg-sunset-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-sunset focus-visible:ring-offset-2 focus-visible:ring-offset-linen transition-colors duration-200"
          >
            Apply to camp
            <ArrowRight className="h-4 w-4" />
          </Link>
          <p className="text-sm text-dust">
            Five-minute form. No commitment.
          </p>
        </div>
      </div>
    </section>
  );
}

function InvestmentTeaser() {
  return (
    <section
      id="investment"
      className="border-y border-court/10 bg-linen-deep/60 py-20 sm:py-24"
    >
      <div className="mx-auto max-w-4xl px-5 sm:px-8">
        <SectionEyebrow>Camp investment</SectionEyebrow>
        <h2 className="mt-3 font-display text-4xl leading-tight text-court-dark sm:text-5xl">
          What being a
          <br />
          <span className="text-court">member gets you.</span>
        </h2>
        <p className="mt-5 max-w-2xl text-lg text-court-dark/80">
          Membership covers court, bar, shade, kitchen, water, power,
          portos — everything that makes camp camp. RV slots are an optional
          add-on. We walk through dues on the interview call.
        </p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
          <Link
            href="/investment"
            className="cursor-pointer inline-flex items-center justify-center gap-2 rounded-md border border-court bg-cream px-6 py-3 text-base font-semibold text-court hover:bg-court hover:text-cream focus:outline-none focus-visible:ring-2 focus-visible:ring-court focus-visible:ring-offset-2 focus-visible:ring-offset-linen transition-colors duration-200"
          >
            See the full breakdown
            <ArrowRight className="h-4 w-4" />
          </Link>
          <p className="text-sm text-dust">Includes how to contribute beyond dues.</p>
        </div>
      </div>
    </section>
  );
}

function FAQ() {
  return (
    <section id="faq" className="border-t border-court/10 py-20 sm:py-24">
      <div className="mx-auto max-w-3xl px-5 sm:px-8">
        <SectionEyebrow>Common questions</SectionEyebrow>
        <h2 className="mt-3 font-display text-4xl leading-tight text-court-dark sm:text-5xl">
          What you&apos;re probably wondering.
        </h2>
        <dl className="mt-10 space-y-8">
          {FAQS.map(({ q, a }) => (
            <div key={q}>
              <dt className="font-display text-lg text-court-dark">{q}</dt>
              <dd className="mt-2 text-court-dark/80 leading-relaxed">{a}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-10 text-sm text-dust">
          Still wondering? Email{" "}
          <a
            href="mailto:info@example.org"
            className="text-court underline-offset-2 hover:underline"
          >
            info@example.org
          </a>
          .
        </p>
      </div>
    </section>
  );
}

function Apply() {
  return (
    <section id="apply" className="py-20 sm:py-28">
      <div className="mx-auto max-w-3xl px-5 sm:px-8">
        <div className="mb-10 text-center sm:text-left">
          <SectionEyebrow>Apply to camp</SectionEyebrow>
          <h2 className="mt-3 font-display text-4xl leading-tight text-court-dark sm:text-5xl">
            Apply for a 2026 roster spot.
          </h2>
          <p className="mt-3 text-xs font-medium uppercase tracking-wider text-dust">
            Application-screened · ~50 spots · We reply within a week
          </p>
          <p className="mt-4 text-lg text-court-dark/75">
            We pick for skill mix, vibe, and what people bring beyond dues.
            Five minutes. No commitment.
          </p>
        </div>
        <div className="rounded-2xl border border-court/15 bg-cream p-6 shadow-sm sm:p-10">
          <FormErrorBoundary>
            <InterestForm />
          </FormErrorBoundary>
        </div>
      </div>
    </section>
  );
}

function CourtBackdrop() {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute -right-12 top-8 hidden h-[460px] w-[640px] text-court opacity-[0.08] md:block"
      viewBox="0 0 640 460"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <rect x="20" y="20" width="600" height="420" rx="4" />
      <line x1="320" y1="20" x2="320" y2="440" />
      <line x1="20" y1="160" x2="620" y2="160" strokeDasharray="4 8" />
      <line x1="20" y1="300" x2="620" y2="300" strokeDasharray="4 8" />
      <line x1="20" y1="230" x2="620" y2="230" />
    </svg>
  );
}
