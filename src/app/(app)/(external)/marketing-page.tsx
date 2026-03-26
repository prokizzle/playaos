import Image from "next/image";
import Link from "next/link";

import {
  ArrowRightIcon,
  BoltIcon,
  CalendarDaysIcon,
  ChartBarIcon,
  ClipboardDocumentCheckIcon,
  CreditCardIcon,
  ShieldCheckIcon,
  TruckIcon,
  UserGroupIcon,
} from "@heroicons/react/24/outline";

import { JsonLd } from "@/components/json-ld";

const FEATURES = [
  {
    icon: UserGroupIcon,
    title: "Member Management",
    description:
      "Applications, vibe checks, approvals, and a full member directory — from first contact to playa veteran.",
  },
  {
    icon: CreditCardIcon,
    title: "Dues & Payments",
    description:
      "Fee tiers, pricing windows, scholarships, and Givebutter integration. Track who's paid and who hasn't.",
  },
  {
    icon: CalendarDaysIcon,
    title: "Shift Scheduling",
    description:
      "Create shift types, set capacity, and let members self-serve signups. Admins see coverage at a glance.",
  },
  {
    icon: ClipboardDocumentCheckIcon,
    title: "Documents & Waivers",
    description: "Digital signatures with automated reminder sequences. Know exactly who still needs to sign.",
  },
  {
    icon: TruckIcon,
    title: "Logistics & Transport",
    description:
      "Caravans, rideshare coordination, shelter assignments, and arrival tracking for build week through strike.",
  },
  {
    icon: ChartBarIcon,
    title: "Reports & Headcounts",
    description:
      "Dietary needs, t-shirt sizes, arrival dates, meal planning — all the data you need to run a smooth camp.",
  },
];

const FAQS = [
  {
    question: "What is PlayaOS?",
    answer:
      "PlayaOS is a camp management platform built for Burning Man theme camps, art cars, and regional burn communities. It handles member applications, dues collection, shift scheduling, document signing, logistics coordination, and reporting — replacing the spreadsheets and group chats most camps rely on.",
  },
  {
    question: "How do I organize a Burning Man theme camp?",
    answer:
      "Start by defining your camp's mission and size, then recruit a leadership team. Use a platform like PlayaOS to accept applications, collect dues, schedule shifts, and coordinate logistics. Key operational areas include member vetting, budget management, meal planning, shelter assignments, and MOOP (Matter Out Of Place) compliance.",
  },
  {
    question: "How much does PlayaOS cost?",
    answer:
      "PlayaOS is free to start. The free plan supports up to 25 members, 1 admin, and 100 monthly broadcasts. Paid plans unlock higher limits, custom domains, and advanced features. Create your camp at playaos.app/orgs/new to get started.",
  },
  {
    question: "What types of organizations can use PlayaOS?",
    answer:
      "PlayaOS supports Burning Man theme camps, art car collectives, mutant vehicles, regional burn camps, festival camps, and any membership-based community that needs applications, dues, shifts, and logistics management.",
  },
  {
    question: "Can each camp have its own branding and subdomain?",
    answer:
      "Yes. Every camp gets its own subdomain (e.g., yourcamp.playaos.app) with isolated data and branding. Members only see their own camp. Paid plans support custom domains.",
  },
];

const ORGANIZATION_JSONLD = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "PlayaOS",
  url: "https://playaos.app",
  logo: "https://playaos.app/logo-nav.png",
  description:
    "Camp management platform for Burning Man theme camps — applications, dues, shifts, logistics, and documents in one place.",
  sameAs: [],
};

const SOFTWARE_JSONLD = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "PlayaOS",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  url: "https://playaos.app",
  description:
    "PlayaOS is a camp management platform built for Burning Man theme camps. It handles member applications, dues collection, shift scheduling, document signing, logistics, and reporting.",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
    description: "Free plan with up to 25 members",
  },
  featureList: [
    "Member applications and approvals",
    "Dues and payment tracking",
    "Shift scheduling",
    "Document signing and waivers",
    "Logistics and transport coordination",
    "Reports and headcounts",
    "Multi-tenant with per-camp subdomains",
  ],
};

const FAQ_JSONLD = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQS.map((faq) => ({
    "@type": "Question",
    name: faq.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: faq.answer,
    },
  })),
};

const BENEFITS = [
  {
    icon: BoltIcon,
    title: "Launch in minutes",
    description:
      "Create your org, invite your leads, and start accepting applications. No setup fees, no dev team required.",
  },
  {
    icon: ShieldCheckIcon,
    title: "Multi-tenant by design",
    description: "Each camp gets its own subdomain, branding, and data isolation. Your members only see your camp.",
  },
  {
    icon: UserGroupIcon,
    title: "Built by camp leads",
    description: "Born from years of running a real Burning Man theme camp. Every feature exists because we needed it.",
  },
];

export function MarketingPage() {
  return (
    <div className="min-h-screen bg-base-100 font-[family-name:var(--font-inter)]">
      <JsonLd data={ORGANIZATION_JSONLD} />
      <JsonLd data={SOFTWARE_JSONLD} />
      <JsonLd data={FAQ_JSONLD} />

      {/* Nav */}
      <nav className="fixed top-0 right-0 left-0 z-50 border-base-300 border-b bg-base-100/90 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link
            href="/"
            className="font-[family-name:var(--font-outfit)] font-bold text-base-content text-xl tracking-tight"
          >
            Playa<span className="text-primary">OS</span>
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="cursor-pointer rounded-lg px-4 py-2 font-medium text-base-content/60 text-sm transition-colors duration-200 hover:text-base-content"
            >
              Sign in
            </Link>
            <Link
              href="/orgs/new"
              className="cursor-pointer rounded-lg bg-primary px-4 py-2 font-medium text-primary-content text-sm transition-colors duration-200 hover:bg-primary/80"
            >
              Get started
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="relative overflow-hidden pt-16">
        <div className="absolute inset-0 bg-gradient-to-b from-primary/5 to-base-100" />
        <div className="relative mx-auto max-w-6xl px-6 pt-20 pb-16 sm:pt-28 sm:pb-24">
          <div className="mx-auto max-w-3xl text-center">
            <p className="mb-4 inline-block rounded-full bg-primary/10 px-4 py-1.5 font-medium text-primary text-sm">
              Camp management, finally organized
            </p>
            <h1 className="mb-6 font-[family-name:var(--font-outfit)] font-extrabold text-4xl text-base-content leading-tight tracking-tight sm:text-6xl sm:leading-tight">
              The operating system for{" "}
              <span className="bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent">
                Burning Man theme camps
              </span>
            </h1>
            <p className="mx-auto mb-10 max-w-2xl text-base-content/60 text-lg leading-relaxed sm:text-xl">
              Applications, dues, shifts, logistics, documents — one platform so camp leads can stop wrangling
              spreadsheets and start building community.
            </p>
            <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
              <Link
                href="/orgs/new"
                className="group flex cursor-pointer items-center gap-2 rounded-xl bg-primary px-8 py-3.5 font-semibold text-primary-content transition-colors duration-200 hover:bg-primary/80"
              >
                Create your camp
                <ArrowRightIcon className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
              <Link
                href="#features"
                className="cursor-pointer rounded-xl border border-base-300 bg-base-100 px-8 py-3.5 font-semibold text-base-content/70 transition-colors duration-200 hover:border-base-300 hover:bg-base-200"
              >
                See features
              </Link>
            </div>
          </div>
        </div>
        {/* Hero image */}
        <div className="relative mx-auto max-w-5xl px-6">
          <div className="overflow-hidden rounded-xl border border-base-300 shadow-2xl shadow-primary/20">
            <Image
              src="/marketing/hero-desert.webp"
              alt="Aerial view of a desert festival at golden hour"
              width={1920}
              height={1024}
              className="w-full"
              priority
              sizes="(max-width: 1280px) 100vw, 1024px"
            />
          </div>
        </div>
      </section>

      {/* Definition block — optimized for AI extraction */}
      <section className="mt-16 py-12">
        <div className="mx-auto max-w-3xl px-6 text-center">
          <h2 className="mb-4 font-[family-name:var(--font-outfit)] font-bold text-2xl text-base-content sm:text-3xl">
            What is PlayaOS?
          </h2>
          <p className="text-base-content/60 text-lg leading-relaxed">
            PlayaOS is a camp management platform built for Burning Man theme camps, art cars, and regional burn
            communities. It replaces the spreadsheets, group chats, and scattered docs most camps rely on with a single
            system for member applications, dues collection, shift scheduling, document signing, logistics coordination,
            and reporting. Each camp gets its own subdomain with isolated data and branding. Free to start, scales with
            your camp.
          </p>
        </div>
      </section>

      {/* Social proof bar */}
      <section className="border-base-300 border-y bg-base-200 py-10">
        <div className="mx-auto max-w-4xl px-6 text-center">
          <p className="mb-1 font-medium text-base-content/40 text-sm uppercase tracking-wider">
            Trusted by theme camps
          </p>
          <p className="text-base-content/60 text-lg">
            Built from <span className="font-semibold text-base-content">real camp ops experience</span> — managing
            members, meals, shifts, and logistics for 50+ person camps since 2019.
          </p>
        </div>
      </section>

      {/* Features grid */}
      <section id="features" className="scroll-mt-20 py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-6">
          <div className="mx-auto mb-16 max-w-2xl text-center">
            <p className="mb-3 font-medium text-primary text-sm uppercase tracking-wider">Features</p>
            <h2 className="mb-4 font-[family-name:var(--font-outfit)] font-bold text-3xl text-base-content tracking-tight sm:text-4xl">
              Everything your camp needs, nothing it doesn&apos;t
            </h2>
            <p className="text-base-content/60 text-lg">
              From the first application to the last MOOP sweep — Playa OS covers the full camp lifecycle.
            </p>
          </div>
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => (
              <div
                key={feature.title}
                className="group cursor-default rounded-2xl border border-base-300 bg-base-100 p-8 transition-all duration-200 hover:border-primary/20 hover:shadow-lg hover:shadow-primary/10"
              >
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/5 text-primary transition-colors duration-200 group-hover:bg-primary/10">
                  <feature.icon className="h-6 w-6" />
                </div>
                <h3 className="mb-2 font-[family-name:var(--font-outfit)] font-semibold text-base-content text-lg">
                  {feature.title}
                </h3>
                <p className="text-base-content/60 text-sm leading-relaxed">{feature.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Dashboard preview */}
      <section className="bg-base-200 py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-6">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <div>
              <p className="mb-3 font-medium text-secondary text-sm uppercase tracking-wider">Admin Dashboard</p>
              <h2 className="mb-6 font-[family-name:var(--font-outfit)] font-bold text-3xl text-base-content tracking-tight sm:text-4xl">
                See your whole camp at a glance
              </h2>
              <p className="mb-6 text-base-content/60 text-lg leading-relaxed">
                Member status, payment tracking, shift coverage, headcounts, dietary needs — all surfaced in a dashboard
                built for camp leads who are juggling a hundred things at once.
              </p>
              <ul className="space-y-3">
                {[
                  "Real-time check-in tracking",
                  "Payment status overview",
                  "Shift coverage gaps",
                  "Document signature progress",
                ].map((item) => (
                  <li key={item} className="flex items-center gap-3 text-base-content/70">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <svg
                        className="h-3.5 w-3.5"
                        fill="none"
                        viewBox="0 0 24 24"
                        strokeWidth={2.5}
                        stroke="currentColor"
                        aria-hidden="true"
                      >
                        <title>Checkmark</title>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                      </svg>
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>
            <div className="overflow-hidden rounded-2xl border border-base-300 shadow-xl">
              <Image
                src="/marketing/feature-dashboard.webp"
                alt="Playa OS admin dashboard showing member management and analytics"
                width={1200}
                height={800}
                className="w-full"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Benefits */}
      <section className="py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-6">
          <div className="mx-auto mb-16 max-w-2xl text-center">
            <p className="mb-3 font-medium text-primary text-sm uppercase tracking-wider">Why Playa OS</p>
            <h2 className="mb-4 font-[family-name:var(--font-outfit)] font-bold text-3xl text-base-content tracking-tight sm:text-4xl">
              Stop building camp tools. Start building camp culture.
            </h2>
          </div>
          <div className="grid gap-8 sm:grid-cols-3">
            {BENEFITS.map((benefit) => (
              <div key={benefit.title} className="text-center">
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary/10 text-secondary">
                  <benefit.icon className="h-7 w-7" />
                </div>
                <h3 className="mb-2 font-[family-name:var(--font-outfit)] font-semibold text-base-content text-lg">
                  {benefit.title}
                </h3>
                <p className="text-base-content/60 text-sm leading-relaxed">{benefit.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="scroll-mt-20 bg-base-200 py-20 sm:py-28">
        <div className="mx-auto max-w-3xl px-6">
          <div className="mb-12 text-center">
            <p className="mb-3 font-medium text-primary text-sm uppercase tracking-wider">FAQ</p>
            <h2 className="font-[family-name:var(--font-outfit)] font-bold text-3xl text-base-content tracking-tight sm:text-4xl">
              Frequently asked questions
            </h2>
          </div>
          <div className="space-y-6">
            {FAQS.map((faq) => (
              <div key={faq.question} className="rounded-2xl border border-base-300 bg-base-100 p-6">
                <h3 className="mb-2 font-semibold text-base-content text-lg">{faq.question}</h3>
                <p className="text-base-content/60 leading-relaxed">{faq.answer}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Community image + CTA */}
      <section className="bg-primary py-20 sm:py-28">
        <div className="mx-auto max-w-4xl px-6 text-center">
          <div className="mx-auto mb-8 h-20 w-20 overflow-hidden rounded-2xl border-2 border-primary-content/20">
            <Image
              src="/marketing/feature-community.webp"
              alt="Abstract community network illustration"
              width={800}
              height={800}
              className="h-full w-full object-cover"
            />
          </div>
          <h2 className="mb-4 font-[family-name:var(--font-outfit)] font-bold text-3xl text-primary-content sm:text-5xl">
            Ready to run your camp like a pro?
          </h2>
          <p className="mx-auto mb-10 max-w-xl text-lg text-primary-content/70">
            Join theme camps who&apos;ve traded spreadsheet chaos for a single source of truth. Free to start, scales
            with your camp.
          </p>
          <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
            <Link
              href="/orgs/new"
              className="group flex cursor-pointer items-center gap-2 rounded-xl bg-base-100 px-8 py-3.5 font-semibold text-primary transition-colors duration-200 hover:bg-primary/5"
            >
              Create your camp
              <ArrowRightIcon className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
            <Link
              href="/login"
              className="cursor-pointer rounded-xl border border-primary-content/30 px-8 py-3.5 font-semibold text-primary-content transition-colors duration-200 hover:border-primary-content/60 hover:bg-primary-content/10"
            >
              Sign in to your camp
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-base-300 border-t bg-base-100 py-12">
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex flex-col items-center justify-between gap-6 sm:flex-row">
            <div>
              <p className="font-[family-name:var(--font-outfit)] font-bold text-base-content text-lg">
                Playa<span className="text-primary">OS</span>
              </p>
              <p className="mt-1 text-base-content/50 text-sm">Camp management for the desert and beyond.</p>
            </div>
            <div className="flex gap-6 text-base-content/50 text-sm">
              <Link href="/terms" className="cursor-pointer transition-colors duration-200 hover:text-base-content">
                Terms
              </Link>
              <Link href="/privacy" className="cursor-pointer transition-colors duration-200 hover:text-base-content">
                Privacy
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
