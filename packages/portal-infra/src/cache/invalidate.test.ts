import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

import { revalidatePath, revalidateTag } from "next/cache";

import { invalidate as invalidateFromIndex } from "./index";
import { invalidate } from "./invalidate";

describe("invalidate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("re-exports invalidate from index", () => {
    invalidateFromIndex.memberProfile();
    expect(revalidatePath).toHaveBeenCalledWith("/member/profile");
  });

  describe("member paths", () => {
    it("memberProfile invalidates /member/profile", () => {
      invalidate.memberProfile();
      expect(revalidatePath).toHaveBeenCalledWith("/member/profile");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberShelter invalidates /member/shelter", () => {
      invalidate.memberShelter();
      expect(revalidatePath).toHaveBeenCalledWith("/member/shelter");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberShifts invalidates /member/shifts", () => {
      invalidate.memberShifts();
      expect(revalidatePath).toHaveBeenCalledWith("/member/shifts");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberDocuments invalidates /member/documents", () => {
      invalidate.memberDocuments();
      expect(revalidatePath).toHaveBeenCalledWith("/member/documents");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberBikes invalidates /member/bikes", () => {
      invalidate.memberBikes();
      expect(revalidatePath).toHaveBeenCalledWith("/member/bikes");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberPacking invalidates /member/packing", () => {
      invalidate.memberPacking();
      expect(revalidatePath).toHaveBeenCalledWith("/member/packing");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberSummerCamp invalidates /member/summer-camp", () => {
      invalidate.memberSummerCamp();
      expect(revalidatePath).toHaveBeenCalledWith("/member/summer-camp");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberPayDues invalidates /member/pay-dues", () => {
      invalidate.memberPayDues();
      expect(revalidatePath).toHaveBeenCalledWith("/member/pay-dues");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberPayRvFees invalidates /member/pay-rv-fees", () => {
      invalidate.memberPayRvFees();
      expect(revalidatePath).toHaveBeenCalledWith("/member/pay-rv-fees");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberCommitments invalidates /member/commitments", () => {
      invalidate.memberCommitments();
      expect(revalidatePath).toHaveBeenCalledWith("/member/commitments");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberGroup invalidates both group views AND the member layout", () => {
      // Admin group creation / leadership transfer changes what the leader sees (PLA-974),
      // and joining or leaving changes whether the "My Group" nav item renders at all
      // (PLA-976) — that lives in the layout, which page revalidation does not touch.
      invalidate.memberGroup();
      expect(revalidatePath).toHaveBeenCalledWith("/member/group");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/member-groups");
      expect(revalidatePath).toHaveBeenCalledWith("/member", "layout");
      expect(revalidatePath).toHaveBeenCalledTimes(3);
    });

    it("eventParticipation invalidates the admin event workspace AND the member layout", () => {
      // A participation decision changes which events a member can pick (declined drops out)
      // and what confirmed-only writes (shelters, shifts) the member pages allow. Both are
      // read by every member page under the layout.
      invalidate.eventParticipation();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/events");
      expect(revalidatePath).toHaveBeenCalledWith("/member", "layout");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });

    it("eventChecklist invalidates the event's requirements page AND the member layout", () => {
      invalidate.eventChecklist("event-1");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/events/event-1/requirements");
      expect(revalidatePath).toHaveBeenCalledWith("/member", "layout");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });

    it("eventDashboard invalidates only that event's admin workspace layout", () => {
      invalidate.eventDashboard("event-a");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/events/event-a", "layout");
      expect(revalidatePath).not.toHaveBeenCalledWith("/admin/events/event-b", "layout");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("events invalidates the admin layout (event context) AND the member event picker", () => {
      invalidate.events();
      expect(revalidatePath).toHaveBeenCalledWith("/admin", "layout");
      expect(revalidatePath).toHaveBeenCalledWith("/member", "layout");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });

    it("memberRideshare invalidates /member/rideshare", () => {
      invalidate.memberRideshare();
      expect(revalidatePath).toHaveBeenCalledWith("/member/rideshare");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });
  });

  describe("admin paths", () => {
    it("adminProfiles invalidates both /admin/profiles and legacy /admin/members", () => {
      invalidate.adminProfiles();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/profiles");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/members");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });

    it("adminApplications invalidates /admin/applications", () => {
      invalidate.adminApplications();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/applications");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminShelters invalidates /admin/shelters", () => {
      invalidate.adminShelters();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/shelters");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminShifts invalidates /admin/shifts", () => {
      invalidate.adminShifts();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/shifts");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminDocuments invalidates /admin/documents", () => {
      invalidate.adminDocuments();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/documents");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("documents invalidates admin and member document surfaces", () => {
      invalidate.documents("org-1");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/dashboard");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/documents");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/documents/signatures");
      expect(revalidatePath).toHaveBeenCalledWith("/member/dashboard");
      expect(revalidatePath).toHaveBeenCalledWith("/member/documents");
      expect(revalidatePath).toHaveBeenCalledTimes(5);
    });

    it("adminPayments invalidates /admin/payments", () => {
      invalidate.adminPayments();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/payments");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminEmail invalidates both /admin/email and /admin/email/history", () => {
      invalidate.adminEmail();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/email");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/email/history");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });

    it("adminScholarships invalidates /admin/scholarships", () => {
      invalidate.adminScholarships();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/scholarships");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminVendors invalidates /admin/vendors", () => {
      invalidate.adminVendors();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/vendors");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminCheckin invalidates /admin/checkin", () => {
      invalidate.adminCheckin();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/checkin");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminTickets invalidates /admin/tickets", () => {
      invalidate.adminTickets();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/tickets");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminMemberTags invalidates /admin/member-tags", () => {
      invalidate.adminMemberTags();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/member-tags");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminKitchen invalidates /admin/kitchen", () => {
      invalidate.adminKitchen();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/kitchen");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminPackingList invalidates both /admin/packing-list and /member/packing", () => {
      invalidate.adminPackingList();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/packing-list");
      expect(revalidatePath).toHaveBeenCalledWith("/member/packing");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });

    it("adminSap invalidates /admin/sap", () => {
      invalidate.adminSap();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/sap");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminTasks invalidates /admin/tasks", () => {
      invalidate.adminTasks();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/tasks");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminBikes invalidates /admin/bikes", () => {
      invalidate.adminBikes();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/bikes");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminInventory invalidates /admin/inventory", () => {
      invalidate.adminInventory();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/inventory");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminBudget invalidates /admin/budget", () => {
      invalidate.adminBudget();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/budget");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminBookkeeping invalidates bookkeeping, archive, and setup", () => {
      invalidate.adminBookkeeping();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/bookkeeping");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/bookkeeping/archive");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/bookkeeping/setup");
      expect(revalidatePath).toHaveBeenCalledTimes(3);
    });
  });

  describe("path-with-argument helpers", () => {
    it("adminMemberDetail invalidates /admin/members/:memberId", () => {
      invalidate.adminMemberDetail("member-1");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/members/member-1");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });
  });

  describe("settings paths", () => {
    it("settingsFees invalidates /admin/settings/fees", () => {
      invalidate.settingsFees();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/fees");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("settingsCommitments invalidates /admin/settings/commitments", () => {
      invalidate.settingsCommitments();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/commitments");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("settingsAddOns invalidates /admin/settings/add-ons", () => {
      invalidate.settingsAddOns();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/add-ons");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("settingsPricing invalidates /admin/settings/pricing", () => {
      invalidate.settingsPricing();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/pricing");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("settingsDiscounts invalidates /admin/settings/discounts", () => {
      invalidate.settingsDiscounts();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/discounts");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("settingsDates invalidates admin and member dates paths", () => {
      invalidate.settingsDates();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/dates");
      expect(revalidatePath).toHaveBeenCalledWith("/member/important-dates");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });

    it("settingsScheduling invalidates /admin/settings/scheduling", () => {
      invalidate.settingsScheduling();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/scheduling");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("settingsYears invalidates /admin/settings/years", () => {
      invalidate.settingsYears();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/years");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("settingsTeams invalidates /admin/settings/teams", () => {
      invalidate.settingsTeams();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/teams");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("settingsGivebutterWidgets invalidates givebutter-widgets, pay-dues, and pay-rv-fees", () => {
      invalidate.settingsGivebutterWidgets();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/givebutter-widgets");
      expect(revalidatePath).toHaveBeenCalledWith("/member/pay-dues");
      expect(revalidatePath).toHaveBeenCalledWith("/member/pay-rv-fees");
      expect(revalidatePath).toHaveBeenCalledTimes(3);
    });

    it("settingsCron invalidates cron settings page", () => {
      invalidate.settingsCron();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/cron");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("settingsIntegrations invalidates integrations and scheduling", () => {
      invalidate.settingsIntegrations();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/integrations");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/scheduling");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });

    it("settingsServices invalidates services, shifts, inventory, tasks", () => {
      invalidate.settingsServices();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/services");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/shifts");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/inventory");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/tasks");
      expect(revalidatePath).toHaveBeenCalledTimes(4);
    });

    it("settingsMemberFeatures invalidates member-features admin page and member layout", () => {
      invalidate.settingsMemberFeatures();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/member-features");
      expect(revalidatePath).toHaveBeenCalledWith("/member", "layout");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });

    it("settingsAuth invalidates auth settings and login", () => {
      invalidate.settingsAuth();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/auth");
      expect(revalidatePath).toHaveBeenCalledWith("/login");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });

    it("settingsBranding invalidates branding settings and root path", () => {
      invalidate.settingsBranding();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/branding");
      expect(revalidatePath).toHaveBeenCalledWith("/");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });
  });

  describe("block-canvas editor", () => {
    it("marketingPagesEdit invalidates the per-page editor route", () => {
      invalidate.marketingPagesEdit("pricing");
      expect(revalidatePath).toHaveBeenCalledWith("/marketing/pages/pricing/edit");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });
  });

  describe("additional admin paths", () => {
    it("adminMeetings invalidates /admin/meetings", () => {
      invalidate.adminMeetings();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/meetings");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminCalendar invalidates /admin/calendar", () => {
      invalidate.adminCalendar();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/calendar");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminDashboard invalidates /admin/dashboard", () => {
      invalidate.adminDashboard();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/dashboard");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminContactsSync invalidates /admin/contacts", () => {
      invalidate.adminContactsSync();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/contacts");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminDrive invalidates /admin/drive", () => {
      invalidate.adminDrive();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/drive");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });
  });

  describe("additional member paths", () => {
    it("memberChecklist invalidates /member/checklist", () => {
      invalidate.memberChecklist();
      expect(revalidatePath).toHaveBeenCalledWith("/member/checklist");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberMeetings invalidates /member/meetings and /member/dashboard", () => {
      invalidate.memberMeetings();
      expect(revalidatePath).toHaveBeenCalledWith("/member/meetings");
      expect(revalidatePath).toHaveBeenCalledWith("/member/dashboard");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });
  });

  describe("CMS invalidation", () => {
    it("sanityContent invalidates tag and multiple pages", () => {
      invalidate.sanityContent();
      expect(revalidateTag).toHaveBeenCalled();
      expect(revalidatePath).toHaveBeenCalledWith("/");
      expect(revalidatePath).toHaveBeenCalledWith("/login");
      expect(revalidatePath).toHaveBeenCalledWith("/apply");
    });

    it("emailContent invalidates email preview", () => {
      invalidate.emailContent();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/email/preview");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });
  });
});
