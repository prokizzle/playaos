# Vertical Landing Pages Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Create 8 static `/for/*` vertical landing pages, a shared layout shell, a "Who it's for" section on the homepage, and a nav dropdown linking to all verticals.

**Architecture:** Extract the existing inline nav into a `MarketingNav` component with a "Use cases" dropdown. Add a `WhoItsFor` section to the main page. Build a `VerticalPage` shell that accepts content props, then create one page file per vertical that passes copy into it. No logic in page files — pure content config.

**Tech Stack:** Next.js 15 App Router (Server Components), Tailwind CSS, DaisyUI, Heroicons, Vitest + Testing Library for render tests.

**Design doc:** `docs/plans/2026-03-07-vertical-landing-pages.md`

**Worktree:** `~/.config/superpowers/worktrees/playa-os/feature/vertical-landing-pages`

---

## Task 1: Extract MarketingNav with "Use cases" dropdown

**Files:**
- Create: `src/app/(external)/_components/marketing-nav.tsx`
- Modify: `src/app/(external)/marketing-page.tsx`

**Step 1: Create `marketing-nav.tsx`**

The nav currently lives inline in `marketing-page.tsx` lines 77–100. Extract it and add a "Use cases" dropdown. Use pure CSS hover (`group`/`group-hover`) — no JS.

```tsx
import Link from "next/link";

const USE_CASES = [
  {
    group: "Burning Man",
    items: [
      { label: "Theme Camp", href: "/" },
      { label: "Art Car Collective", href: "/for/art-car" },
      { label: "Mutant Vehicle", href: "/for/mutant-vehicle" },
    ],
  },
  {
    group: "Beyond the Playa",
    items: [
      { label: "Festival Camp", href: "/for/festival-camp" },
      { label: "Regional Burn", href: "/for/regional-burn" },
    ],
  },
  {
    group: "Organizations",
    items: [
      { label: "Membership", href: "/for/membership" },
      { label: "Operations", href: "/for/operations" },
      { label: "Lite", href: "/for/lite" },
    ],
  },
] as const;

export function MarketingNav() {
  return (
    <nav className="fixed top-0 right-0 left-0 z-50 border-gray-100 border-b bg-white/90 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <Link
          href="/"
          className="font-[family-name:var(--font-outfit)] font-bold text-gray-900 text-xl tracking-tight"
        >
          Playa<span className="text-violet-600">OS</span>
        </Link>

        <div className="flex items-center gap-6">
          {/* Use cases dropdown */}
          <div className="group relative hidden sm:block">
            <button
              type="button"
              className="flex items-center gap-1 font-medium text-gray-600 text-sm transition-colors hover:text-gray-900"
            >
              Use cases
              <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                <path
                  fillRule="evenodd"
                  d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
                  clipRule="evenodd"
                />
              </svg>
            </button>

            {/* Dropdown panel */}
            <div className="invisible absolute left-1/2 top-full z-10 mt-2 w-56 -translate-x-1/2 rounded-xl border border-gray-100 bg-white py-2 opacity-0 shadow-lg transition-all duration-150 group-hover:visible group-hover:opacity-100">
              {USE_CASES.map((section) => (
                <div key={section.group} className="px-3 pb-2 pt-1">
                  <p className="mb-1 px-2 font-medium text-gray-400 text-xs uppercase tracking-wider">
                    {section.group}
                  </p>
                  {section.items.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      className="block rounded-lg px-2 py-1.5 text-gray-700 text-sm transition-colors hover:bg-violet-50 hover:text-violet-700"
                    >
                      {item.label}
                    </Link>
                  ))}
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="cursor-pointer rounded-lg px-4 py-2 font-medium text-gray-600 text-sm transition-colors duration-200 hover:text-gray-900"
            >
              Sign in
            </Link>
            <Link
              href="/orgs/new"
              className="cursor-pointer rounded-lg bg-violet-600 px-4 py-2 font-medium text-sm text-white transition-colors duration-200 hover:bg-violet-700"
            >
              Get started
            </Link>
          </div>
        </div>
      </div>
    </nav>
  );
}
```

**Step 2: Replace inline nav in `marketing-page.tsx`**

- Add import: `import { MarketingNav } from "./_components/marketing-nav";`
- Replace the entire `<nav>...</nav>` block (lines 77–100) with `<MarketingNav />`

**Step 3: Run the dev server briefly to verify nav renders**

```bash
cd ~/.config/superpowers/worktrees/playa-os/feature/vertical-landing-pages
pnpm dev
```

Visit `http://localhost:3000` — verify nav looks identical, dropdown appears on hover over "Use cases".

**Step 4: Run tests**

```bash
pnpm test
```

Expected: 2097 passed, 0 failed.

**Step 5: Commit**

```bash
git add src/app/(external)/_components/marketing-nav.tsx src/app/(external)/marketing-page.tsx
git commit -m "feat(marketing): extract MarketingNav with Use cases dropdown"
```

---

## Task 2: Create WhoItsFor section

**Files:**
- Create: `src/app/(external)/_components/who-its-for.tsx`

**Step 1: Write the component**

```tsx
import Link from "next/link";
import {
  BoltIcon,
  TruckIcon,
  UserGroupIcon,
  MapPinIcon,
  CreditCardIcon,
  ClipboardDocumentCheckIcon,
  SparklesIcon,
  AdjustmentsHorizontalIcon,
} from "@heroicons/react/24/outline";

const VERTICALS = [
  {
    icon: TruckIcon,
    label: "Art Car Collective",
    description: "Vehicle registration, crew management, shifts",
    href: "/for/art-car",
  },
  {
    icon: SparklesIcon,
    label: "Mutant Vehicle",
    description: "Crew signups and shift coverage — lightweight",
    href: "/for/mutant-vehicle",
  },
  {
    icon: MapPinIcon,
    label: "Festival Camp",
    description: "Applications, shelters, shifts, payments",
    href: "/for/festival-camp",
  },
  {
    icon: BoltIcon,
    label: "Regional Burn Camp",
    description: "Like a BM camp without SAP and caravans",
    href: "/for/regional-burn",
  },
  {
    icon: CreditCardIcon,
    label: "Membership Only",
    description: "Just member management and dues",
    href: "/for/membership",
  },
  {
    icon: ClipboardDocumentCheckIcon,
    label: "Operations",
    description: "Shifts, tasks, inventory, and budget",
    href: "/for/operations",
  },
  {
    icon: UserGroupIcon,
    label: "Lite",
    description: "Membership, dues, and basic communication",
    href: "/for/lite",
  },
  {
    icon: AdjustmentsHorizontalIcon,
    label: "Other",
    description: "Something else? Customize your feature set.",
    href: "/for/other",
  },
] as const;

export function WhoItsFor() {
  return (
    <section className="py-20 sm:py-28">
      <div className="mx-auto max-w-6xl px-6">
        <div className="mx-auto mb-16 max-w-2xl text-center">
          <p className="mb-3 font-medium text-sm text-violet-600 uppercase tracking-wider">Who it&apos;s for</p>
          <h2 className="mb-4 font-[family-name:var(--font-outfit)] font-bold text-3xl text-gray-900 tracking-tight sm:text-4xl">
            Built for Burning Man. Works everywhere.
          </h2>
          <p className="text-gray-600 text-lg">
            Whether you&apos;re running a 200-person theme camp or a small art car crew, Playa OS adapts to your
            operation.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {VERTICALS.map((v) => (
            <Link
              key={v.href}
              href={v.href}
              className="group flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-6 transition-all duration-200 hover:border-violet-200 hover:shadow-lg hover:shadow-violet-100/50"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600 transition-colors duration-200 group-hover:bg-violet-100">
                <v.icon className="h-5 w-5" />
              </div>
              <div>
                <h3 className="mb-1 font-[family-name:var(--font-outfit)] font-semibold text-gray-900 text-sm">
                  {v.label}
                </h3>
                <p className="text-gray-500 text-xs leading-relaxed">{v.description}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
```

**Step 2: Run tests**

```bash
pnpm test
```

Expected: 2097 passed, 0 failed (no new tests needed — component has no logic).

**Step 3: Commit**

```bash
git add src/app/(external)/_components/who-its-for.tsx
git commit -m "feat(marketing): add WhoItsFor section component"
```

---

## Task 3: Add WhoItsFor to main marketing page

**Files:**
- Modify: `src/app/(external)/marketing-page.tsx`

**Step 1: Import and insert**

Add import at top of `marketing-page.tsx`:
```tsx
import { WhoItsFor } from "./_components/who-its-for";
```

Insert `<WhoItsFor />` between the Dashboard Preview section (`</section>` ending around line 243) and the Benefits section (`{/* Benefits */}` around line 245):

```tsx
      {/* Who it's for */}
      <WhoItsFor />

      {/* Benefits */}
```

**Step 2: Run tests**

```bash
pnpm test
```

Expected: 2097 passed, 0 failed.

**Step 3: Commit**

```bash
git add src/app/(external)/marketing-page.tsx
git commit -m "feat(marketing): add Who it's for section to main page"
```

---

## Task 4: Create VerticalPage shell

**Files:**
- Create: `src/app/(external)/_components/vertical-page.tsx`

**Step 1: Write the shell**

```tsx
import Link from "next/link";
import { ArrowRightIcon } from "@heroicons/react/24/outline";
import { MarketingNav } from "./marketing-nav";

interface Feature {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
}

interface Benefit {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
}

interface VerticalPageProps {
  badge: string;
  headline: string;
  subheadline: string;
  cta: string;
  features: Feature[];
  benefits: Benefit[];
  closing: {
    headline: string;
    body: string;
  };
}

export function VerticalPage({ badge, headline, subheadline, cta, features, benefits, closing }: VerticalPageProps) {
  return (
    <div className="min-h-screen bg-white font-[family-name:var(--font-inter)]">
      <MarketingNav />

      {/* Hero */}
      <section className="relative overflow-hidden pt-16">
        <div className="absolute inset-0 bg-gradient-to-b from-violet-50 to-white" />
        <div className="relative mx-auto max-w-6xl px-6 pt-20 pb-16 sm:pt-28 sm:pb-24">
          <div className="mx-auto max-w-3xl text-center">
            <p className="mb-4 inline-block rounded-full bg-violet-100 px-4 py-1.5 font-medium text-sm text-violet-700">
              {badge}
            </p>
            <h1 className="mb-6 font-[family-name:var(--font-outfit)] font-extrabold text-4xl text-gray-900 leading-tight tracking-tight sm:text-6xl sm:leading-tight">
              {headline}
            </h1>
            <p className="mx-auto mb-10 max-w-2xl text-gray-600 text-lg leading-relaxed sm:text-xl">{subheadline}</p>
            <Link
              href="/orgs/new"
              className="group inline-flex cursor-pointer items-center gap-2 rounded-xl bg-violet-600 px-8 py-3.5 font-semibold text-white transition-colors duration-200 hover:bg-violet-700"
            >
              {cta}
              <ArrowRightIcon className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-6">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feature) => (
              <div
                key={feature.title}
                className="group cursor-default rounded-2xl border border-gray-100 bg-white p-8 transition-all duration-200 hover:border-violet-200 hover:shadow-lg hover:shadow-violet-100/50"
              >
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-violet-50 text-violet-600 transition-colors duration-200 group-hover:bg-violet-100">
                  <feature.icon className="h-6 w-6" />
                </div>
                <h3 className="mb-2 font-[family-name:var(--font-outfit)] font-semibold text-gray-900 text-lg">
                  {feature.title}
                </h3>
                <p className="text-gray-600 text-sm leading-relaxed">{feature.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Benefits */}
      <section className="bg-gray-50 py-20 sm:py-28">
        <div className="mx-auto max-w-6xl px-6">
          <div className="grid gap-8 sm:grid-cols-3">
            {benefits.map((benefit) => (
              <div key={benefit.title} className="text-center">
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-orange-50 text-orange-600">
                  <benefit.icon className="h-7 w-7" />
                </div>
                <h3 className="mb-2 font-[family-name:var(--font-outfit)] font-semibold text-gray-900 text-lg">
                  {benefit.title}
                </h3>
                <p className="text-gray-600 text-sm leading-relaxed">{benefit.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Closing CTA */}
      <section className="bg-violet-600 py-20 sm:py-28">
        <div className="mx-auto max-w-4xl px-6 text-center">
          <h2 className="mb-4 font-[family-name:var(--font-outfit)] font-bold text-3xl text-white sm:text-5xl">
            {closing.headline}
          </h2>
          <p className="mx-auto mb-10 max-w-xl text-lg text-violet-200">{closing.body}</p>
          <Link
            href="/orgs/new"
            className="group inline-flex cursor-pointer items-center gap-2 rounded-xl bg-white px-8 py-3.5 font-semibold text-violet-700 transition-colors duration-200 hover:bg-violet-50"
          >
            {cta}
            <ArrowRightIcon className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-gray-100 border-t bg-white py-12">
        <div className="mx-auto max-w-6xl px-6">
          <div className="flex flex-col items-center justify-between gap-6 sm:flex-row">
            <div>
              <p className="font-[family-name:var(--font-outfit)] font-bold text-gray-900 text-lg">
                Playa<span className="text-violet-600">OS</span>
              </p>
              <p className="mt-1 text-gray-500 text-sm">Run your camp. Enjoy the playa.</p>
            </div>
            <div className="flex gap-6 text-gray-500 text-sm">
              <Link href="/terms" className="cursor-pointer transition-colors duration-200 hover:text-gray-900">
                Terms
              </Link>
              <Link href="/privacy" className="cursor-pointer transition-colors duration-200 hover:text-gray-900">
                Privacy
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
```

**Step 2: Run tests**

```bash
pnpm test
```

Expected: 2097 passed, 0 failed.

**Step 3: Commit**

```bash
git add src/app/(external)/_components/vertical-page.tsx
git commit -m "feat(marketing): add VerticalPage shared layout shell"
```

---

## Task 5: Create /for/art-car page

**Files:**
- Create: `src/app/(external)/for/art-car/page.tsx`

**Step 1: Write the page**

```tsx
import type { Metadata } from "next";
import {
  TruckIcon,
  UserGroupIcon,
  CalendarDaysIcon,
  CreditCardIcon,
  BoltIcon,
  ShieldCheckIcon,
} from "@heroicons/react/24/outline";
import { VerticalPage } from "../../_components/vertical-page";

export const metadata: Metadata = {
  title: "Art Car Collective Management — Playa OS",
  description: "Vehicle registration, crew management, and shift scheduling built for the art cars that make the playa move.",
};

export default function ArtCarPage() {
  return (
    <VerticalPage
      badge="Art Car Collectives"
      headline="Your crew, your route, your shift coverage"
      subheadline="Vehicle registration, crew management, and shift scheduling — built for the art cars that make the playa move."
      cta="Set up your collective"
      features={[
        {
          icon: TruckIcon,
          title: "Vehicle Registration",
          description: "Track your vehicle's details, registration status, and DMV paperwork in one place.",
        },
        {
          icon: UserGroupIcon,
          title: "Crew Management",
          description: "Applications, approvals, and a full crew directory. Know who's riding and who's driving.",
        },
        {
          icon: CalendarDaysIcon,
          title: "Shift Scheduling",
          description: "Operator slots, safety roles, and support crew — set capacity and let people self-sign.",
        },
        {
          icon: CreditCardIcon,
          title: "Dues & Payments",
          description: "Collect crew fees, track who's paid, and manage scholarships. Givebutter integration included.",
        },
      ]}
      benefits={[
        {
          icon: BoltIcon,
          title: "Launch in minutes",
          description: "Create your collective, invite your leads, and start accepting crew applications immediately.",
        },
        {
          icon: ShieldCheckIcon,
          title: "Your data, isolated",
          description: "Your crew roster and vehicle info stay private. No cross-camp bleed.",
        },
        {
          icon: UserGroupIcon,
          title: "Built by burners",
          description: "Born from years of running real playa operations. Every feature exists because we needed it.",
        },
      ]}
      closing={{
        headline: "Ready to run a tighter ship?",
        body: "Free to start. Set up your art car collective in minutes.",
      }}
    />
  );
}
```

**Step 2: Run tests**

```bash
pnpm test
```

Expected: 2097 passed, 0 failed.

**Step 3: Commit**

```bash
git add src/app/(external)/for/art-car/page.tsx
git commit -m "feat(marketing): add /for/art-car vertical landing page"
```

---

## Task 6: Create /for/mutant-vehicle page

**Files:**
- Create: `src/app/(external)/for/mutant-vehicle/page.tsx`

**Step 1: Write the page**

```tsx
import type { Metadata } from "next";
import {
  TruckIcon,
  UserGroupIcon,
  CalendarDaysIcon,
  BoltIcon,
  ShieldCheckIcon,
} from "@heroicons/react/24/outline";
import { VerticalPage } from "../../_components/vertical-page";

export const metadata: Metadata = {
  title: "Mutant Vehicle Crew Management — Playa OS",
  description: "Crew signups and shift coverage for mutant vehicles — lightweight, no overhead.",
};

export default function MutantVehiclePage() {
  return (
    <VerticalPage
      badge="Mutant Vehicles"
      headline="Less paperwork, more road time"
      subheadline="Crew signups, shift coverage, and the basics — without the overhead of a full camp operation."
      cta="Set up your vehicle"
      features={[
        {
          icon: TruckIcon,
          title: "Vehicle Details",
          description: "Keep your registration info, safety docs, and DMV status organized and accessible.",
        },
        {
          icon: UserGroupIcon,
          title: "Crew Management",
          description: "Manage operators, safety crew, and passengers. Know who's authorized and who's not.",
        },
        {
          icon: CalendarDaysIcon,
          title: "Shift Coverage",
          description: "Set operator slots by night, track who's driving when, and spot coverage gaps at a glance.",
        },
      ]}
      benefits={[
        {
          icon: BoltIcon,
          title: "Lightweight by design",
          description: "No kitchen modules, no shelter assignments. Just the crew and shift tools you actually need.",
        },
        {
          icon: ShieldCheckIcon,
          title: "Your data, isolated",
          description: "Your crew roster stays private. No cross-vehicle bleed.",
        },
        {
          icon: UserGroupIcon,
          title: "Built by burners",
          description: "Born from years on the playa. Every feature exists because we needed it.",
        },
      ]}
      closing={{
        headline: "Spend less time on logistics. More time on the playa.",
        body: "Free to start. Set up your mutant vehicle in minutes.",
      }}
    />
  );
}
```

**Step 2: Commit**

```bash
git add src/app/(external)/for/mutant-vehicle/page.tsx
git commit -m "feat(marketing): add /for/mutant-vehicle vertical landing page"
```

---

## Task 7: Create /for/festival-camp page

**Files:**
- Create: `src/app/(external)/for/festival-camp/page.tsx`

**Step 1: Write the page**

```tsx
import type { Metadata } from "next";
import {
  UserGroupIcon,
  CreditCardIcon,
  CalendarDaysIcon,
  ClipboardDocumentCheckIcon,
  TruckIcon,
  BoltIcon,
  ShieldCheckIcon,
} from "@heroicons/react/24/outline";
import { VerticalPage } from "../../_components/vertical-page";

export const metadata: Metadata = {
  title: "Festival Camp Management Software — Playa OS",
  description: "Applications, dues, shifts, and waivers — the full camp stack for any festival, anywhere.",
};

export default function FestivalCampPage() {
  return (
    <VerticalPage
      badge="Festival Camps"
      headline="Run any festival camp. Not just on the playa."
      subheadline="Applications, dues, shifts, waivers — the full camp stack for any festival, anywhere. Battle-tested at Burning Man. Works everywhere."
      cta="Set up your camp"
      features={[
        {
          icon: UserGroupIcon,
          title: "Member Management",
          description: "Applications, approvals, and a full member directory — from first contact to festival veteran.",
        },
        {
          icon: CreditCardIcon,
          title: "Dues & Payments",
          description: "Fee tiers, pricing windows, and scholarships. Track who's paid and who hasn't.",
        },
        {
          icon: CalendarDaysIcon,
          title: "Shift Scheduling",
          description: "Create shift types, set capacity, and let members self-serve signups.",
        },
        {
          icon: ClipboardDocumentCheckIcon,
          title: "Documents & Waivers",
          description: "Digital signatures with automated reminder sequences. Know exactly who still needs to sign.",
        },
        {
          icon: TruckIcon,
          title: "Logistics",
          description: "Shelter assignments, arrival tracking, and headcounts for smooth event operations.",
        },
      ]}
      benefits={[
        {
          icon: BoltIcon,
          title: "Launch in minutes",
          description: "Create your org, invite your leads, and start accepting applications. No setup fees.",
        },
        {
          icon: ShieldCheckIcon,
          title: "Your camp, your data",
          description: "Each camp gets its own subdomain and private member space.",
        },
        {
          icon: UserGroupIcon,
          title: "Built by camp leads",
          description: "Every feature exists because real camp leads needed it. No bloat, no guesswork.",
        },
      ]}
      closing={{
        headline: "One less spreadsheet before the festival.",
        body: "Free to start. Set up your camp in minutes — not weeks.",
      }}
    />
  );
}
```

**Step 2: Commit**

```bash
git add src/app/(external)/for/festival-camp/page.tsx
git commit -m "feat(marketing): add /for/festival-camp vertical landing page"
```

---

## Task 8: Create /for/regional-burn page

**Files:**
- Create: `src/app/(external)/for/regional-burn/page.tsx`

**Step 1: Write the page**

```tsx
import type { Metadata } from "next";
import {
  UserGroupIcon,
  CreditCardIcon,
  CalendarDaysIcon,
  ClipboardDocumentCheckIcon,
  ChartBarIcon,
  BoltIcon,
  ShieldCheckIcon,
} from "@heroicons/react/24/outline";
import { VerticalPage } from "../../_components/vertical-page";

export const metadata: Metadata = {
  title: "Regional Burn Camp Management — Playa OS",
  description: "Built for burns. All of them. AfrikaBurn, Firefly, Nowhere, Transformus — if your event has a principle, your camp has a home here.",
};

export default function RegionalBurnPage() {
  return (
    <VerticalPage
      badge="Regional Burn Camps"
      headline="Built for burns. All of them."
      subheadline="AfrikaBurn, Firefly, Nowhere, Transformus — if your event has a principle, your camp has a home here."
      cta="Set up your camp"
      features={[
        {
          icon: UserGroupIcon,
          title: "Member Management",
          description: "Applications, vibe checks, approvals, and a full member directory.",
        },
        {
          icon: CreditCardIcon,
          title: "Dues & Payments",
          description: "Fee tiers, scholarships, and payment tracking. Givebutter integration included.",
        },
        {
          icon: CalendarDaysIcon,
          title: "Shift Scheduling",
          description: "Create shift types, set capacity, and let members self-sign. See coverage at a glance.",
        },
        {
          icon: ClipboardDocumentCheckIcon,
          title: "Documents & Waivers",
          description: "Digital signatures with automated reminders. Know exactly who still needs to sign.",
        },
        {
          icon: ChartBarIcon,
          title: "Headcounts & Reports",
          description: "Dietary needs, arrival dates, meal planning — all the data to run a smooth camp.",
        },
      ]}
      benefits={[
        {
          icon: BoltIcon,
          title: "Works without SAP or caravans",
          description: "All the camp management power of a BM setup, without features you don't need.",
        },
        {
          icon: ShieldCheckIcon,
          title: "Your camp, your data",
          description: "Each camp gets its own subdomain and private member space.",
        },
        {
          icon: UserGroupIcon,
          title: "Built by burners",
          description: "Born from years of running a real Burning Man theme camp. The culture translates.",
        },
      ]}
      closing={{
        headline: "Your burn deserves better than a spreadsheet.",
        body: "Free to start. Your leads will thank you.",
      }}
    />
  );
}
```

**Step 2: Commit**

```bash
git add src/app/(external)/for/regional-burn/page.tsx
git commit -m "feat(marketing): add /for/regional-burn vertical landing page"
```

---

## Task 9: Create /for/membership page

**Files:**
- Create: `src/app/(external)/for/membership/page.tsx`

**Step 1: Write the page**

```tsx
import type { Metadata } from "next";
import {
  UserGroupIcon,
  CreditCardIcon,
  BoltIcon,
  ShieldCheckIcon,
  EnvelopeIcon,
  MagnifyingGlassIcon,
} from "@heroicons/react/24/outline";
import { VerticalPage } from "../../_components/vertical-page";

export const metadata: Metadata = {
  title: "Membership Management Software — Playa OS",
  description: "Dues tiers, a searchable directory, and payment tracking. Everything a membership org needs.",
};

export default function MembershipPage() {
  return (
    <VerticalPage
      badge="Membership Organizations"
      headline="Member management without the spreadsheet"
      subheadline="Dues tiers, a searchable directory, and payment tracking. Everything a membership org needs, nothing it doesn't."
      cta="Set up your organization"
      features={[
        {
          icon: UserGroupIcon,
          title: "Member Directory",
          description: "A searchable, filterable directory of all your members. Always up to date.",
        },
        {
          icon: CreditCardIcon,
          title: "Dues & Payments",
          description: "Multiple fee tiers, payment tracking, and automated reminders. Know who's current.",
        },
        {
          icon: EnvelopeIcon,
          title: "Communication",
          description: "Broadcast emails, member announcements, and targeted messaging by status or tag.",
        },
        {
          icon: MagnifyingGlassIcon,
          title: "Member Search",
          description: "Find any member instantly. Filter by status, dues, tags, or custom fields.",
        },
      ]}
      benefits={[
        {
          icon: BoltIcon,
          title: "Launch in minutes",
          description: "Create your org, invite your admins, and start onboarding members the same day.",
        },
        {
          icon: ShieldCheckIcon,
          title: "Your data, isolated",
          description: "Your member roster and payment history stay private.",
        },
        {
          icon: UserGroupIcon,
          title: "No bloat",
          description: "Just the tools you need for membership management. No camp-specific noise.",
        },
      ]}
      closing={{
        headline: "Run your membership like a pro.",
        body: "Free to start. No setup fees, no dev team required.",
      }}
    />
  );
}
```

**Step 2: Commit**

```bash
git add src/app/(external)/for/membership/page.tsx
git commit -m "feat(marketing): add /for/membership vertical landing page"
```

---

## Task 10: Create /for/operations page

**Files:**
- Create: `src/app/(external)/for/operations/page.tsx`

**Step 1: Write the page**

```tsx
import type { Metadata } from "next";
import {
  CalendarDaysIcon,
  ClipboardDocumentCheckIcon,
  ChartBarIcon,
  BoltIcon,
  ShieldCheckIcon,
  UserGroupIcon,
} from "@heroicons/react/24/outline";
import { VerticalPage } from "../../_components/vertical-page";

export const metadata: Metadata = {
  title: "Operations Management Software — Playa OS",
  description: "Shifts, tasks, and coverage gaps — one place for ops leads who need to know who's where and when.",
};

export default function OperationsPage() {
  return (
    <VerticalPage
      badge="Operations Teams"
      headline="Shifts, tasks, coverage — one place"
      subheadline="Build shift types, set capacity, track coverage gaps. Built for leads who need to know who's where and when."
      cta="Set up your operation"
      features={[
        {
          icon: CalendarDaysIcon,
          title: "Shift Scheduling",
          description: "Create shift types, set capacity per role, and let people self-sign. See gaps at a glance.",
        },
        {
          icon: ClipboardDocumentCheckIcon,
          title: "Task Management",
          description: "Assign tasks, track completion, and chase down what's still open.",
        },
        {
          icon: ChartBarIcon,
          title: "Coverage Reports",
          description: "See shift fill rates, identify gaps before they become problems.",
        },
      ]}
      benefits={[
        {
          icon: BoltIcon,
          title: "Launch in minutes",
          description: "Create your org and start building your shift schedule immediately.",
        },
        {
          icon: ShieldCheckIcon,
          title: "Your data, isolated",
          description: "Your ops data stays private and scoped to your organization.",
        },
        {
          icon: UserGroupIcon,
          title: "Built for real ops",
          description: "Forged running complex multi-day event operations. No hypothetical features.",
        },
      ]}
      closing={{
        headline: "Stop chasing coverage gaps. Start running ops.",
        body: "Free to start. Set up your operation in minutes.",
      }}
    />
  );
}
```

**Step 2: Commit**

```bash
git add src/app/(external)/for/operations/page.tsx
git commit -m "feat(marketing): add /for/operations vertical landing page"
```

---

## Task 11: Create /for/lite page

**Files:**
- Create: `src/app/(external)/for/lite/page.tsx`

**Step 1: Write the page**

```tsx
import type { Metadata } from "next";
import {
  UserGroupIcon,
  CreditCardIcon,
  EnvelopeIcon,
  BoltIcon,
  ShieldCheckIcon,
} from "@heroicons/react/24/outline";
import { VerticalPage } from "../../_components/vertical-page";

export const metadata: Metadata = {
  title: "Simple Group Management Software — Playa OS Lite",
  description: "Members, dues, and basic communication. No complexity you don't need.",
};

export default function LitePage() {
  return (
    <VerticalPage
      badge="Small Organizations"
      headline="Just the basics. Done well."
      subheadline="Members, dues, and simple communication. No complexity you don't need."
      cta="Get started free"
      features={[
        {
          icon: UserGroupIcon,
          title: "Member Directory",
          description: "A simple, searchable list of your members. Add, remove, and update as needed.",
        },
        {
          icon: CreditCardIcon,
          title: "Dues Tracking",
          description: "Track who's paid and who hasn't. Send reminders. Keep it simple.",
        },
        {
          icon: EnvelopeIcon,
          title: "Basic Communication",
          description: "Broadcast emails to your whole group or specific subsets. No marketing platform required.",
        },
      ]}
      benefits={[
        {
          icon: BoltIcon,
          title: "Up in minutes",
          description: "No onboarding call, no setup fee, no dev team. Just create and go.",
        },
        {
          icon: ShieldCheckIcon,
          title: "Stays simple",
          description: "Only the features you need. You can always add more later.",
        },
        {
          icon: UserGroupIcon,
          title: "Grows with you",
          description: "Start Lite. Unlock more features as your group gets more complex.",
        },
      ]}
      closing={{
        headline: "Small group, big coordination. Sorted.",
        body: "Free to start. No credit card required.",
      }}
    />
  );
}
```

**Step 2: Commit**

```bash
git add src/app/(external)/for/lite/page.tsx
git commit -m "feat(marketing): add /for/lite vertical landing page"
```

---

## Task 12: Create /for/other page

**Files:**
- Create: `src/app/(external)/for/other/page.tsx`

**Step 1: Write the page**

```tsx
import type { Metadata } from "next";
import {
  AdjustmentsHorizontalIcon,
  UserGroupIcon,
  CreditCardIcon,
  CalendarDaysIcon,
  BoltIcon,
  ShieldCheckIcon,
} from "@heroicons/react/24/outline";
import { VerticalPage } from "../../_components/vertical-page";

export const metadata: Metadata = {
  title: "Custom Organization Management — Playa OS",
  description: "Not sure which preset fits? Start here and configure exactly what your org needs.",
};

export default function OtherPage() {
  return (
    <VerticalPage
      badge="Custom Organizations"
      headline="Bend it to fit your camp"
      subheadline="Not sure which preset fits? Start here and configure exactly what your org needs — members, payments, shifts, documents, or all of the above."
      cta="Create your organization"
      features={[
        {
          icon: AdjustmentsHorizontalIcon,
          title: "Choose your features",
          description: "Enable only what you need. Start with members and add shifts or payments later.",
        },
        {
          icon: UserGroupIcon,
          title: "Member Management",
          description: "Applications, approvals, and a full directory — available if you need it.",
        },
        {
          icon: CreditCardIcon,
          title: "Dues & Payments",
          description: "Fee tiers, payment tracking, and Givebutter integration — available if you need it.",
        },
        {
          icon: CalendarDaysIcon,
          title: "Shift Scheduling",
          description: "Shift types, capacity, and self-serve signups — available if you need it.",
        },
      ]}
      benefits={[
        {
          icon: BoltIcon,
          title: "Launch in minutes",
          description: "Pick your preset, name your org, and start immediately. No setup fees.",
        },
        {
          icon: ShieldCheckIcon,
          title: "Your data, isolated",
          description: "Your own subdomain and private member space from day one.",
        },
        {
          icon: UserGroupIcon,
          title: "Built for real organizations",
          description: "Every feature was built because a real group needed it. No filler.",
        },
      ]}
      closing={{
        headline: "Whatever you're running, we've got a setup for it.",
        body: "Free to start. Configure as you go.",
      }}
    />
  );
}
```

**Step 2: Commit**

```bash
git add src/app/(external)/for/other/page.tsx
git commit -m "feat(marketing): add /for/other vertical landing page"
```

---

## Task 13: Add animated switching text to main page hero

**Files:**
- Create: `src/app/(external)/_components/animated-headline.tsx`
- Modify: `src/app/(external)/marketing-page.tsx`

**Step 1: Create `animated-headline.tsx`**

This is a client component — the only JS on the marketing page.

```tsx
"use client";

import { useEffect, useState } from "react";

const PHRASES = [
  "Burning Man theme camps",
  "art car collectives",
  "regional burns",
  "festival camps",
  "your community",
] as const;

const INTERVAL_MS = 2800;

export function AnimatedHeadline() {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const id = setInterval(() => {
      setVisible(false);
      setTimeout(() => {
        setIndex((i) => (i + 1) % PHRASES.length);
        setVisible(true);
      }, 300);
    }, INTERVAL_MS);
    return () => clearInterval(id);
  }, []);

  return (
    <span
      className="bg-gradient-to-r from-violet-600 to-orange-500 bg-clip-text text-transparent transition-opacity duration-300"
      style={{ opacity: visible ? 1 : 0 }}
    >
      {PHRASES[index]}
    </span>
  );
}
```

**Step 2: Update `marketing-page.tsx` hero headline**

Add import:
```tsx
import { AnimatedHeadline } from "./_components/animated-headline";
```

Replace the static gradient span in the `<h1>` (currently lines 112–114):

```tsx
// Before:
<span className="bg-gradient-to-r from-violet-600 to-orange-500 bg-clip-text text-transparent">
  Burning Man theme camps
</span>

// After:
<AnimatedHeadline />
```

**Step 3: Run tests**

```bash
pnpm test
```

Expected: 2097 passed, 0 failed.

**Step 4: Commit**

```bash
git add src/app/(external)/_components/animated-headline.tsx src/app/(external)/marketing-page.tsx
git commit -m "feat(marketing): add animated switching text to hero headline"
```

---

## Final Verification

**Step 1: Build check**

```bash
cd ~/.config/superpowers/worktrees/playa-os/feature/vertical-landing-pages
pnpm run build 2>&1 | tail -20
```

Expected: build completes with no errors. All `/for/*` routes appear in the output.

**Step 2: Spot-check routes**

Start dev server and manually verify:
- `/` — nav has "Use cases" dropdown, "Who it's for" section visible
- `/for/art-car` — renders with correct headline and features
- `/for/festival-camp` — renders with correct headline
- `/for/lite` — renders with simplified feature set

**Step 3: Run full test suite**

```bash
pnpm test
```

Expected: 2097 passed, 0 failed.
