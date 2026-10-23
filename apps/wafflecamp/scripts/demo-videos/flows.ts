import type { DemoFlow } from "./types";

export const DEMO_FLOWS: DemoFlow[] = [
  {
    id: "google-oauth-integrations",
    title: "Google OAuth Integrations",
    description: "Admin connects Google Calendar, Drive, and Contacts from Integrations settings.",
    storageState: "e2e/.auth/admin.json",
    requiresAuth: true,
    steps: [
      {
        title: "Open Integrations",
        route: "/admin/settings/integrations",
        narration: "Open the Admin Integrations page to manage connected providers.",
      },
      {
        title: "Review Google Services",
        route: "/admin/settings/integrations",
        narration: "Google Calendar, Drive, and Contacts are shown as separate services with clear connection states.",
      },
      {
        title: "Connect Service",
        route: "/admin/settings/integrations",
        narration: "Use Connect to launch OAuth and grant only the required scopes for each service.",
      },
    ],
  },
  {
    id: "pay-dues-wizard",
    title: "Pay Dues Wizard",
    description: "Member walkthrough of dues setup and payment completion.",
    storageState: "e2e/.auth/member.json",
    requiresAuth: true,
    steps: [
      {
        title: "Start Payment Flow",
        route: "/member/pay-dues",
        narration: "Members open Pay Dues to review balances and payment options.",
      },
      {
        title: "Confirm Payment Details",
        route: "/member/pay-dues",
        narration: "The wizard guides members through details and confirms exactly what is owed.",
      },
      {
        title: "Submit Payment",
        route: "/member/pay-dues",
        narration: "After confirmation, payment is submitted and the member receives clear status feedback.",
      },
    ],
  },
  {
    id: "application-flow",
    title: "Application Flow",
    description: "New applicant fills the camp application wizard.",
    storageState: "e2e/.auth/applicant.json",
    requiresAuth: true,
    steps: [
      {
        title: "Open Application",
        route: "/apply",
        narration: "Applicants start at the application wizard introduction and progress through each section.",
      },
      {
        title: "Complete Profile Questions",
        route: "/apply",
        narration: "Each step captures logistics, participation, and background details with validation.",
      },
      {
        title: "Submit Application",
        route: "/apply",
        narration: "When all required sections are complete, applicants submit and receive confirmation.",
      },
    ],
  },
  {
    id: "admin-dashboard",
    title: "Admin Dashboard",
    description: "Admin overview of payments, members, and operational tools.",
    storageState: "e2e/.auth/admin.json",
    requiresAuth: true,
    steps: [
      {
        title: "Open Admin Dashboard",
        route: "/admin/dashboard",
        narration: "The dashboard summarizes camp operations in one place for fast triage.",
      },
      {
        title: "Inspect Payments",
        route: "/admin/payments",
        narration: "Payment tracking surfaces dues progress and outstanding balances.",
      },
      {
        title: "Manage Members",
        route: "/admin/members",
        narration: "Member management tools support profile review and operational follow-up.",
      },
    ],
  },
];

export const getFlowById = (flowId: string): DemoFlow => {
  const flow = DEMO_FLOWS.find((candidate) => candidate.id === flowId);
  if (!flow) {
    throw new Error(`Unknown demo flow: ${flowId}`);
  }
  return flow;
};
