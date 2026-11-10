// This file IS the canonical cache-invalidation surface for the portal stack.
// The repo policy "no revalidatePath outside src/lib/cache/invalidate.ts" is the
// old, root-app-only location; src/lib/cache/invalidate.ts is now a shim that
// re-exports from here. The hookify guard allowlist needs the same update in a
// follow-up — tracked but out of scope for the extraction PR.
import { revalidatePath, revalidateTag } from "next/cache";

export const invalidate = {
  // Member paths
  memberProfile: () => revalidatePath("/member/profile"),
  memberShelter: () => revalidatePath("/member/shelter"),
  memberShifts: () => revalidatePath("/member/shifts"),
  memberDocuments: () => revalidatePath("/member/documents"),
  memberBikes: () => revalidatePath("/member/bikes"),
  memberPacking: () => revalidatePath("/member/packing"),
  memberChecklist: () => revalidatePath("/member/checklist"),
  memberSummerCamp: () => revalidatePath("/member/summer-camp"),
  memberPayDues: () => revalidatePath("/member/pay-dues"),
  memberPayRvFees: () => revalidatePath("/member/pay-rv-fees"),
  memberCommitments: () => revalidatePath("/member/commitments"),
  memberRideshare: () => revalidatePath("/member/rideshare"),
  memberMarketplace: () => revalidatePath("/member/marketplace"),
  // Both surfaces read the same rows: the leader's own group view and the admin
  // management page (PLA-974). An admin creating a group or moving leadership
  // changes what the leader sees, so revalidate both or one goes stale.
  memberGroup: () => {
    revalidatePath("/member/group");
    revalidatePath("/admin/member-groups");
    // The member layout decides whether the "My Group" nav item is shown (PLA-976), so
    // joining or leaving a group changes the nav — not just these pages. Without this the
    // link survives after leaving. Same reason as settingsMemberFeatures below.
    revalidatePath("/member", "layout");
  },

  // A participation decision changes which events a member can select (declined rows drop
  // out) and whether confirmed-only writes such as shelters and shifts are allowed. Every
  // member page reads that through the layout, so revalidate the layout, not single pages.
  eventParticipation: () => {
    revalidatePath("/admin/events");
    revalidatePath("/member", "layout");
  },

  // One event's preparation checklist (playa-0i3qp.4): an organizer editing items or a volunteer
  // completing one changes the organizer readiness page and the member event pages, whose
  // checklist and onboarding gate both read through the member layout. Callers validate the id.
  eventChecklist: (eventId: string) => {
    revalidatePath(`/admin/events/${eventId}/requirements`);
    revalidatePath("/member", "layout");
  },
  // One event's organizer workspace (overview, roster, coverage and every other page under it).
  // Registration, preparation and shift writes for this event change its counts; other events'
  // workspaces read other rows and stay cached.
  eventDashboard: (eventId: string) => revalidatePath(`/admin/events/${eventId}`, "layout"),

  // Creating, editing, publishing or archiving an event changes the request event context, which
  // the admin layout resolves for every admin page (including the /admin/events workspace), and the
  // member event picker in the member layout: a published event becomes selectable, an archived
  // one changes state.
  events: () => {
    revalidatePath("/admin", "layout");
    revalidatePath("/member", "layout");
  },

  // Admin paths
  adminAccounts: () => revalidatePath("/admin/accounts"),
  adminProfiles: () => {
    revalidatePath("/admin/profiles");
    revalidatePath("/admin/members"); // Legacy path during transition
  },
  adminApplications: () => revalidatePath("/admin/applications"),
  adminApplicationDetail: (id: string) => revalidatePath(`/admin/applications/${id}`),
  adminMemberDetail: (memberId: string) => revalidatePath(`/admin/members/${memberId}`),
  adminShelters: () => revalidatePath("/admin/shelters"),
  adminShifts: () => revalidatePath("/admin/shifts"),
  adminDocuments: () => revalidatePath("/admin/documents"),
  documents: (_orgId: string) => {
    revalidatePath("/admin/dashboard");
    revalidatePath("/admin/documents");
    revalidatePath("/admin/documents/signatures");
    revalidatePath("/member/dashboard");
    revalidatePath("/member/documents");
  },
  adminPayments: () => revalidatePath("/admin/payments"),
  adminUnattributedPayments: () => revalidatePath("/admin/payments/unattributed"),
  adminEmail: () => {
    revalidatePath("/admin/email");
    revalidatePath("/admin/email/history");
  },
  adminEmailSettings: () => {
    revalidatePath("/admin/email/settings");
  },
  adminNotifications: () => revalidatePath("/admin/notifications"),
  adminScholarships: () => {
    revalidatePath("/admin/scholarships");
  },
  adminVendors: () => {
    revalidatePath("/admin/vendors");
  },
  adminCheckin: () => revalidatePath("/admin/checkin"),
  adminTickets: () => revalidatePath("/admin/tickets"),
  adminMemberTags: () => revalidatePath("/admin/member-tags"),
  adminVehiclePasses: () => revalidatePath("/admin/vehicle-passes"),
  adminKitchen: () => revalidatePath("/admin/kitchen"),
  adminPackingList: () => {
    revalidatePath("/admin/packing-list");
    revalidatePath("/member/packing");
  },
  adminSap: () => revalidatePath("/admin/sap"),
  adminTasks: () => revalidatePath("/admin/tasks"),
  adminBikes: () => revalidatePath("/admin/bikes"),
  adminInventory: () => revalidatePath("/admin/inventory"),
  adminShopping: () => revalidatePath("/admin/shopping"),
  adminBookkeeping: () => {
    revalidatePath("/admin/bookkeeping");
    revalidatePath("/admin/bookkeeping/archive");
    revalidatePath("/admin/bookkeeping/setup");
  },
  adminBudget: () => revalidatePath("/admin/budget"),
  adminMeetings: () => revalidatePath("/admin/meetings"),
  adminCalendar: () => revalidatePath("/admin/calendar"),
  adminDashboard: () => revalidatePath("/admin/dashboard"),
  adminContactsSync: () => revalidatePath("/admin/contacts"),
  adminDrive: () => revalidatePath("/admin/drive"),
  memberMeetings: () => {
    revalidatePath("/member/meetings");
    revalidatePath("/member/dashboard");
  },

  // Sanity CMS content (bust unstable_cache by tag + revalidate all CMS-driven pages)
  sanityContent: () => {
    revalidateTag("sanity", "max");
    revalidatePath("/");
    revalidatePath("/login");
    revalidatePath("/auth/verify");
    revalidatePath("/apply");
    revalidatePath("/apply/status");
    revalidatePath("/member/pay-dues");
  },
  /** Invalidate cached email template content from Sanity.
   *  Email content uses unstable_cache with a 5-minute TTL, so changes
   *  propagate automatically within 5 minutes. This invalidator clears
   *  the preview routes for immediate admin feedback. */
  emailContent: () => {
    revalidatePath("/admin/email/preview");
  },

  // Settings
  settingsFees: () => revalidatePath("/admin/settings/fees"),
  settingsGivebutter: () => revalidatePath("/admin/settings/givebutter"),
  settingsCommitments: () => revalidatePath("/admin/settings/commitments"),
  settingsAddOns: () => revalidatePath("/admin/settings/add-ons"),
  settingsPricing: () => revalidatePath("/admin/settings/pricing"),
  settingsDiscounts: () => revalidatePath("/admin/settings/discounts"),
  settingsDates: () => {
    revalidatePath("/admin/settings/dates");
    revalidatePath("/member/important-dates");
  },
  settingsScheduling: () => revalidatePath("/admin/settings/scheduling"),
  settingsIntegrations: () => {
    revalidatePath("/admin/settings/integrations");
    revalidatePath("/admin/settings/scheduling");
  },
  adminIntegrations: () => {
    revalidatePath("/admin/settings/integrations");
    revalidatePath("/admin/calendar");
  },
  settingsYears: () => revalidatePath("/admin/settings/years"),
  settingsTeams: () => revalidatePath("/admin/settings/teams"),
  settingsGivebutterWidgets: () => {
    revalidatePath("/admin/settings/givebutter-widgets");
    revalidatePath("/member/pay-dues");
    revalidatePath("/member/pay-rv-fees");
  },
  settingsCron: () => revalidatePath("/admin/settings/cron"),
  settingsServices: () => {
    revalidatePath("/admin/settings/services");
    revalidatePath("/admin/shifts");
    revalidatePath("/admin/inventory");
    revalidatePath("/admin/tasks");
  },
  settingsAuth: () => {
    revalidatePath("/admin/settings/auth");
    revalidatePath("/login");
  },
  settingsMemberFeatures: () => {
    revalidatePath("/admin/settings/member-features");
    // Refresh the whole member segment so the nav + route guards pick up the change.
    revalidatePath("/member", "layout");
  },
  settingsQuestionnaire: () => {
    revalidatePath("/admin/settings/questionnaire");
    revalidatePath("/member", "layout");
  },
  settingsBranding: () => {
    revalidatePath("/admin/settings/branding");
    revalidatePath("/");
  },

  // Editor route only — the marketing site is rebuilt via publishPage's deploy hook.
  marketingPagesEdit: (pageId: string) => revalidatePath(`/marketing/pages/${pageId}/edit`),
};
