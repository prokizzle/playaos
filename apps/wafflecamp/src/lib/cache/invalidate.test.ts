import { NEXT_CACHE_IMPLICIT_TAG_ID } from "next/dist/lib/constants";
import { getImplicitTags } from "next/dist/server/lib/implicit-tags";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));

import { revalidatePath } from "next/cache";

import { invalidate as invalidateFromIndex } from "@/lib/cache";

import { invalidate, MARKETING_PATHS } from "./invalidate";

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
      expect(revalidatePath).toHaveBeenCalledWith("/member");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });

    it("profile invalidation preserves shelter post-save screens until explicit refresh", async () => {
      invalidate.memberProfile();
      const { tags } = await getImplicitTags("/(portal)/member/dashboard/page", "/member/dashboard", null);
      const invalidatedTags = vi
        .mocked(revalidatePath)
        .mock.calls.map(([path, type]) => `${NEXT_CACHE_IMPLICIT_TAG_ID}${path}${type ? `/${type}` : ""}`);
      expect(invalidatedTags.some((tag) => tags.includes(tag))).toBe(false);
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

    it("signing refreshes the member layout gate as well as the documents page", async () => {
      invalidate.memberDocuments();
      expect(revalidatePath).toHaveBeenCalledWith("/member/documents");
      const { tags } = await getImplicitTags("/(portal)/member/dashboard/page", "/member/dashboard", null);
      const invalidatedTags = vi
        .mocked(revalidatePath)
        .mock.calls.map(([path, type]) => `${NEXT_CACHE_IMPLICIT_TAG_ID}${path}${type ? `/${type}` : ""}`);
      expect(invalidatedTags.some((tag) => tags.includes(tag))).toBe(true);
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });

    it("memberBikes invalidates /member/bikes", () => {
      invalidate.memberBikes();
      expect(revalidatePath).toHaveBeenCalledWith("/member/bikes");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberPacking invalidates /member/packing, /member/shopping, and /member/pack-organizer", () => {
      invalidate.memberPacking();
      expect(revalidatePath).toHaveBeenCalledWith("/member/packing");
      expect(revalidatePath).toHaveBeenCalledWith("/member/shopping");
      expect(revalidatePath).toHaveBeenCalledWith("/member/pack-organizer");
      expect(revalidatePath).toHaveBeenCalledTimes(3);
    });

    it("memberShopping invalidates /member/shopping, /member/packing, and /member/pack-organizer", () => {
      invalidate.memberShopping();
      expect(revalidatePath).toHaveBeenCalledWith("/member/shopping");
      expect(revalidatePath).toHaveBeenCalledWith("/member/packing");
      expect(revalidatePath).toHaveBeenCalledWith("/member/pack-organizer");
      expect(revalidatePath).toHaveBeenCalledTimes(3);
    });

    it("memberPackOrganizer invalidates /member/pack-organizer layout, /member/packing, and /member/shopping", () => {
      invalidate.memberPackOrganizer();
      expect(revalidatePath).toHaveBeenCalledWith("/member/pack-organizer", "layout");
      expect(revalidatePath).toHaveBeenCalledWith("/member/packing");
      expect(revalidatePath).toHaveBeenCalledWith("/member/shopping");
      expect(revalidatePath).toHaveBeenCalledTimes(3);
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

    it("memberRideshare invalidates /member/rideshare", () => {
      invalidate.memberRideshare();
      expect(revalidatePath).toHaveBeenCalledWith("/member/rideshare");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberChecklist invalidates /member/checklist", () => {
      invalidate.memberChecklist();
      expect(revalidatePath).toHaveBeenCalledWith("/member/checklist");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("memberMeetings invalidates meetings and dashboard", () => {
      invalidate.memberMeetings();
      expect(revalidatePath).toHaveBeenCalledWith("/member/meetings");
      expect(revalidatePath).toHaveBeenCalledWith("/member/dashboard");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
    });
  });

  describe("admin paths", () => {
    it("adminProfiles invalidates /admin/profiles, legacy /admin/members, and /admin/accounts", () => {
      invalidate.adminProfiles();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/profiles");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/members");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/accounts");
      expect(revalidatePath).toHaveBeenCalledTimes(4);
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

    it("adminScholarships invalidates scholarships and Givebutter settings", () => {
      invalidate.adminScholarships();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/scholarships");
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/givebutter");
      expect(revalidatePath).toHaveBeenCalledTimes(2);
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

    it("adminPackingList invalidates /admin/packing-list, /member/packing, /member/shopping, and /member/pack-organizer", () => {
      invalidate.adminPackingList();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/packing-list");
      expect(revalidatePath).toHaveBeenCalledWith("/member/packing");
      expect(revalidatePath).toHaveBeenCalledWith("/member/shopping");
      expect(revalidatePath).toHaveBeenCalledWith("/member/pack-organizer");
      expect(revalidatePath).toHaveBeenCalledTimes(4);
    });

    it("adminSap invalidates /admin/sap", () => {
      invalidate.adminSap();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/sap");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("adminBikes invalidates /admin/bikes", () => {
      invalidate.adminBikes();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/bikes");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it.each([
      ["adminEmailDelivery", invalidate.adminEmailDelivery, "/admin/email/delivery"],
      ["adminMeetings", invalidate.adminMeetings, "/admin/meetings"],
      ["adminCalendar", invalidate.adminCalendar, "/admin/calendar"],
      ["adminIntegrations", invalidate.adminIntegrations, "/admin/settings/integrations"],
      ["adminContactsSync", invalidate.adminContactsSync, "/admin/contacts"],
      ["adminAccounts", invalidate.adminAccounts, "/admin/accounts"],
      ["adminLogistics", invalidate.adminLogistics, "/admin/logistics"],
      ["adminWebhooks", invalidate.adminWebhooks, "/admin/webhooks"],
    ])("%s invalidates expected path", (_name, invalidatePath, expectedPath) => {
      invalidatePath();
      expect(revalidatePath).toHaveBeenCalledWith(expectedPath);
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });
  });

  describe("settings paths", () => {
    it("settingsFees invalidates /admin/settings/fees", () => {
      invalidate.settingsFees();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/fees");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("settingsDates invalidates dates and member pages", () => {
      invalidate.settingsDates();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/dates");
      expect(revalidatePath).toHaveBeenCalledWith("/member/important-dates");
      expect(revalidatePath).toHaveBeenCalledWith("/member/dashboard");
      expect(revalidatePath).toHaveBeenCalledTimes(3);
    });

    it("settingsScheduling invalidates /admin/settings/scheduling", () => {
      invalidate.settingsScheduling();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/scheduling");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("bookkeepingActiveYear invalidates /admin/bookkeeping/active-year", () => {
      invalidate.bookkeepingActiveYear();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/bookkeeping/active-year");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("bookkeepingArchive invalidates /admin/bookkeeping/archive layout", () => {
      invalidate.bookkeepingArchive();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/bookkeeping/archive", "layout");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
    });

    it("settingsGivebutterWidgets invalidates givebutter-widgets, pay-dues, and pay-rv-fees", () => {
      invalidate.settingsGivebutterWidgets();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/givebutter-widgets");
      expect(revalidatePath).toHaveBeenCalledWith("/member/pay-dues");
      expect(revalidatePath).toHaveBeenCalledWith("/member/pay-rv-fees");
      expect(revalidatePath).toHaveBeenCalledTimes(3);
    });

    it("settingsGivebutter invalidates /admin/settings/givebutter", () => {
      invalidate.settingsGivebutter();
      expect(revalidatePath).toHaveBeenCalledWith("/admin/settings/givebutter");
      expect(revalidatePath).toHaveBeenCalledTimes(1);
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
  });

  describe("marketing paths", () => {
    it("marketingPaths invalidates every configured marketing path", () => {
      invalidate.marketingPaths();

      for (const path of MARKETING_PATHS) {
        expect(revalidatePath).toHaveBeenCalledWith(path);
      }
      expect(revalidatePath).toHaveBeenCalledTimes(MARKETING_PATHS.length);
    });
  });
});
