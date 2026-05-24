export interface FeatureSection {
  title: string;
  description: string;
  icon: string;
  details: ReadonlyArray<string>;
}

export const FEATURE_SECTIONS: ReadonlyArray<FeatureSection> = [
  {
    title: "Member Management",
    description:
      "Keep track of every member across seasons. Store profiles, contact info, emergency contacts, dietary needs, and role history. Search and filter your roster instantly.",
    icon: "M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z",
    details: [
      "Per-member profiles with photos, bios, and contact info",
      "Role-based access: super admin, admin, lead, member",
      "Search and filter across your entire roster",
      "Season-over-season member history",
      "Emergency contact and medical info tracking",
    ],
  },
  {
    title: "Applications & Onboarding",
    description:
      "Accept and review applications with customizable forms. Automate the approval pipeline and send onboarding sequences to get new members up to speed.",
    icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4",
    details: [
      "Custom application forms per camp",
      "Multi-step review workflow with admin notes",
      "Automated approval and rejection emails",
      "Onboarding email sequences via Brevo",
      "Application status tracking dashboard",
    ],
  },
  {
    title: "Shelter Assignments",
    description:
      "Visualize your camp layout and assign members to shelters. Track capacity, manage waitlists, and handle last-minute swaps with ease.",
    icon: "M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6",
    details: [
      "Define shelter types with custom capacity",
      "Drag-and-drop member assignment",
      "Capacity tracking and availability at a glance",
      "Roommate preferences and constraints",
      "Export shelter lists for on-site logistics",
    ],
  },
  {
    title: "Shift Scheduling",
    description:
      "Build shift templates for recurring duties, let members self-sign-up, and track attendance. Ensure fair distribution so nobody gets stuck with all the MOOP sweeps.",
    icon: "M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z",
    details: [
      "Shift templates for repeating schedules",
      "Member self-signup with capacity limits",
      "Fair distribution tracking across members",
      "Real-time check-in and attendance tracking",
      "Shift reminders via email and push",
    ],
  },
  {
    title: "Payments & Dues",
    description:
      "Collect camp dues online with Stripe. Track who has paid, send automated reminders, and generate financial reports for transparency.",
    icon: "M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z",
    details: [
      "Online payment collection via Stripe",
      "Payment status dashboard",
      "Automated reminder emails for overdue dues",
      "Partial payment and installment support",
      "Financial reporting and export",
    ],
  },
  {
    title: "Kitchen Operations",
    description:
      "Plan meals for the entire camp, manage dietary restrictions, generate shopping lists, and coordinate kitchen shifts. AI-powered briefings help your kitchen leads prepare.",
    icon: "M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z",
    details: [
      "Meal planning with dietary need tracking",
      "AI-generated shopping lists",
      "Kitchen shift coordination",
      "AI-powered daily briefings for kitchen leads",
      "Allergen and dietary restriction management",
    ],
  },
];
