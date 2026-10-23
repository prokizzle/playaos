import { revalidatePath } from "next/cache";

export const MARKETING_PATHS = ["/about", "/events", "/gallery", "/join"] as const;

export const invalidate = {
  // Member paths
  memberProfile: () => {
    revalidatePath("/member/profile");
    revalidatePath("/member");
  },
  memberShelter: () => revalidatePath("/member/shelter"),
  memberShifts: () => revalidatePath("/member/shifts"),
  memberDocuments: () => {
    revalidatePath("/member/documents");
    revalidatePath("/(portal)/member", "layout");
  },
  memberBikes: () => revalidatePath("/member/bikes"),
  bikeInterest: () => {
    revalidatePath("/member/bike-interest");
    revalidatePath("/member");
    revalidatePath("/admin/bikes");
    revalidatePath("/admin/bikes/all-responses");
  },
  memberPacking: () => {
    revalidatePath("/member/packing");
    revalidatePath("/member/shopping");
    revalidatePath("/member/pack-organizer");
  },
  memberShopping: () => {
    revalidatePath("/member/shopping");
    revalidatePath("/member/packing");
    revalidatePath("/member/pack-organizer");
  },
  memberPackOrganizer: () => {
    revalidatePath("/member/pack-organizer", "layout");
    revalidatePath("/member/packing");
    revalidatePath("/member/shopping");
  },
  memberChecklist: () => revalidatePath("/member/checklist"),
  memberSummerCamp: () => revalidatePath("/member/summer-camp"),
  memberPayDues: () => revalidatePath("/member/pay-dues"),
  memberPayRvFees: () => revalidatePath("/member/pay-rv-fees"),
  memberRideshare: () => revalidatePath("/member/rideshare"),

  // Admin paths
  adminProfiles: () => {
    revalidatePath("/admin/profiles");
    revalidatePath("/admin/members"); // Legacy path during transition
    revalidatePath("/admin/accounts");
    revalidatePath("/member/directory");
  },
  adminApplications: () => revalidatePath("/admin/applications"),
  adminShelters: () => revalidatePath("/admin/shelters"),
  adminShifts: () => revalidatePath("/admin/shifts"),
  adminDocuments: () => revalidatePath("/admin/documents"),
  adminPayments: () => revalidatePath("/admin/payments"),
  adminEmail: () => {
    revalidatePath("/admin/email");
    revalidatePath("/admin/email/history");
  },
  adminEmailDelivery: () => revalidatePath("/admin/email/delivery"),
  adminScholarships: () => {
    revalidatePath("/admin/scholarships");
    revalidatePath("/admin/settings/givebutter");
  },
  adminTickets: () => revalidatePath("/admin/tickets"),
  adminMemberTags: () => revalidatePath("/admin/member-tags"),
  adminPackingList: () => {
    revalidatePath("/admin/packing-list");
    revalidatePath("/member/packing");
    revalidatePath("/member/shopping");
    revalidatePath("/member/pack-organizer");
  },
  adminSap: () => revalidatePath("/admin/sap"),
  adminBikes: () => revalidatePath("/admin/bikes"),
  adminMeetings: () => revalidatePath("/admin/meetings"),
  adminCalendar: () => revalidatePath("/admin/calendar"),
  adminIntegrations: () => revalidatePath("/admin/settings/integrations"),
  adminContactsSync: () => revalidatePath("/admin/contacts"),
  adminAccounts: () => revalidatePath("/admin/accounts"),
  memberMeetings: () => {
    revalidatePath("/member/meetings");
    revalidatePath("/member/dashboard");
  },

  // Settings
  settingsFees: () => revalidatePath("/admin/settings/fees"),
  settingsDates: () => {
    revalidatePath("/admin/settings/dates");
    revalidatePath("/member/important-dates");
    revalidatePath("/member/dashboard");
  },
  settingsScheduling: () => revalidatePath("/admin/settings/scheduling"),
  settingsIntegrations: () => {
    revalidatePath("/admin/settings/integrations");
    revalidatePath("/admin/settings/scheduling");
  },
  settingsGivebutter: () => revalidatePath("/admin/settings/givebutter"),
  bookkeepingActiveYear: () => revalidatePath("/admin/bookkeeping/active-year"),
  bookkeepingArchive: () => revalidatePath("/admin/bookkeeping/archive", "layout"),
  settingsGivebutterWidgets: () => {
    revalidatePath("/admin/settings/givebutter-widgets");
    revalidatePath("/member/pay-dues");
    revalidatePath("/member/pay-rv-fees");
  },
  settingsCron: () => revalidatePath("/admin/settings/cron"),
  adminLogistics: () => revalidatePath("/admin/logistics"),
  adminWebhooks: () => revalidatePath("/admin/webhooks"),

  // Marketing paths (Sanity webhook revalidation)
  marketingPaths: () => {
    for (const path of MARKETING_PATHS) {
      revalidatePath(path);
    }
  },
};
