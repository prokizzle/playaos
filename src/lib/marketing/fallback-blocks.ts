import type { Block } from "@playaos/ui-kit";

export function homeFallbackBlocks(appUrl: string): ReadonlyArray<Block> {
  return [
    {
      id: "home-hero-1",
      kind: "hero",
      props: {
        eyebrow: "Built for camp organizers",
        title: "Camp Management, Simplified",
        subtitle:
          "PlayaOS is the all-in-one platform for running your camp. Manage members, applications, shelters, shifts, payments, and kitchen operations from a single dashboard.",
        primaryCta: { label: "Start Free", href: `${appUrl}/login` },
        secondaryCta: { label: "See Pricing", href: "/pricing" },
      },
    },
    {
      id: "home-feat-1",
      kind: "featureGrid",
      props: {
        heading: "Everything your camp needs",
        features: [
          {
            id: "home-f-1",
            title: "Member Management",
            body: "Track every member across seasons. Profiles, roles, contact info, and history all in one place.",
          },
          {
            id: "home-f-2",
            title: "Applications & Onboarding",
            body: "Customizable application forms, review workflows, and automated onboarding sequences for new members.",
          },
          {
            id: "home-f-3",
            title: "Shelter Assignments",
            body: "Map your camp layout, assign shelters to members, and manage capacity with visual tools.",
          },
          {
            id: "home-f-4",
            title: "Shift Scheduling",
            body: "Create shift templates, let members sign up, and track who showed up. Fair distribution built in.",
          },
          {
            id: "home-f-5",
            title: "Payments & Dues",
            body: "Collect camp dues online, track payment status, send reminders, and generate financial reports.",
          },
          {
            id: "home-f-6",
            title: "Kitchen Operations",
            body: "Plan meals, generate shopping lists, manage dietary needs, and coordinate kitchen shifts with AI assistance.",
          },
        ],
      },
    },
    {
      id: "home-cta-1",
      kind: "cta",
      props: {
        headline: "Ready to simplify your camp?",
        body: "Join camps already using PlayaOS to manage their operations. Get started in minutes, not days.",
        cta: { label: "Start Free", href: `${appUrl}/login` },
      },
    },
  ];
}

export function pricingFallbackBlocks(appUrl: string): ReadonlyArray<Block> {
  return [
    {
      id: "hero-1",
      kind: "hero",
      props: {
        title: "Pricing that grows with your camp",
        subtitle: "Start free, upgrade when you need more. No surprises, no per-seat tax.",
        primaryCta: { label: "Get started free", href: `${appUrl}/sign-up` },
        secondaryCta: { label: "Talk to us", href: "mailto:hello@playaos.app" },
      },
    },
    {
      id: "feat-1",
      kind: "featureGrid",
      props: {
        heading: "Everything you need to run a camp",
        features: [
          {
            id: "f-members",
            title: "Member management",
            body: "Invite, approve, and manage member rosters per camp.",
          },
          {
            id: "f-shifts",
            title: "Shift scheduling",
            body: "Build, publish, and track shift coverage with realtime updates.",
          },
          {
            id: "f-payments",
            title: "Payments + dues",
            body: "Collect dues, track balances, and reconcile per-member contributions.",
          },
        ],
      },
    },
    {
      id: "cta-1",
      kind: "cta",
      props: {
        headline: "Ready to run your camp the easy way?",
        body: "Free for up to 25 members. Upgrade any time.",
        cta: { label: "Start free", href: `${appUrl}/sign-up` },
      },
    },
  ];
}
