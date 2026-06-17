export interface FeatureSection {
  title: string;
  description: string;
  icon: string;
  details: ReadonlyArray<string>;
}

export const FEATURE_SECTIONS: ReadonlyArray<FeatureSection> = [
  {
    title: "Members & roster",
    description:
      "Keep every camper in one roster, burn after burn. Profiles, contact info, emergency contacts, dietary needs, and ticket status, so you always know who is actually coming.",
    icon: "M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z",
    details: [
      "Profiles with photos, bios, and contact info",
      "Roles: super admin, admin, lead, member",
      "Search and filter your whole roster",
      "Year-over-year history across burns",
      "Emergency contact, dietary, and ticket status (have, need, STEP)",
    ],
  },
  {
    title: "Applications & vibe checks",
    description:
      "Take applications, run your vibe checks, and bring new campmates on board without losing anyone in a group chat. Build the application your camp actually asks, then move people through it.",
    icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4",
    details: [
      "Custom application forms per camp",
      "Vibe-check scheduling with interviewer notes",
      "Review pipeline with approve, waitlist, and decline",
      "Automated approval and waitlist emails",
      "Onboarding sequences for new campmates",
    ],
  },
  {
    title: "Shelters & placement",
    description:
      "Map your camp footprint and put everyone under cover. RVs, shiftpods, hexayurts, and tents, with power and capacity tracked so placement stops living in your head.",
    icon: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6",
    details: [
      "Shelter types with custom capacity",
      "Assign campmates to RVs, shiftpods, and tents",
      "Track 30-amp and 50-amp RV power",
      "Capacity and availability at a glance",
      "Roommate preferences and last-minute swaps",
    ],
  },
  {
    title: "Shifts & labor",
    description:
      "Build the shift schedule once, then let campmates sign up and check in. Fair distribution is built in, so nobody gets stuck with every MOOP sweep.",
    icon: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z",
    details: [
      "Shift templates for repeating duties",
      "Self-signup with capacity limits",
      "Fair-distribution tracking across the crew",
      "Real-time check-in and attendance",
      "Shift reminders by email and push",
    ],
  },
  {
    title: "Dues & payments",
    description:
      "Collect camp dues online through Givebutter and see who has paid at a glance. Dues cover shared infrastructure, so this is about splitting real costs fairly, not turning a profit.",
    icon: "M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
    details: [
      "Online dues collection through Givebutter",
      "Fee tiers and early-bird pricing windows",
      "Scholarships and discount codes",
      "Payment-status dashboard with reminders",
      "Financial reporting and export",
    ],
  },
  {
    title: "Kitchen & meals",
    description:
      "Feed the whole camp without the daily scramble. Plan meals, track dietary needs and allergies, generate shopping lists, and staff the kitchen, with AI briefings to help your kitchen leads prep.",
    icon: "M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z",
    details: [
      "Meal planning with dietary tracking",
      "AI-generated shopping lists",
      "Kitchen shift coordination",
      "Daily AI briefings for kitchen leads",
      "Allergen and dietary-restriction management",
    ],
  },
];
