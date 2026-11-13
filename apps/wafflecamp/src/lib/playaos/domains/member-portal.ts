import type { EventSummary, MemberBootstrap, MemberDashboard, PlayaOSClient } from "@playaos/api-client";

import { loadMemberContext, type MemberContext } from "@/app/(portal)/member/load-member-context";
import { getOnboardingSteps } from "@/lib/cms";
import { isValidAttendanceResponse } from "@/lib/contracts/attendance";
import { sanitizeContractHtml } from "@/lib/documents/contract-html";
import { AuthError } from "@/lib/errors/errors";
import { checkAllGates } from "@/lib/gates";
import { createClient } from "@/lib/supabase/server";

import type { EventSelectionScope } from "../event-selection";
import { type PlayaosBackend, resolveBackend } from "../flag";
import { loadLegacyMemberDashboard } from "./member-dashboard-legacy";

type LegacyDashboard = Awaited<ReturnType<typeof loadLegacyMemberDashboard>>;
type Dashboard = Omit<LegacyDashboard, "profile" | "importantDates"> & {
  profile: Omit<LegacyDashboard["profile"], "referral_code"> & { referral_code: string | null };
  importantDates: { id: string; title: string; date: string }[] | null;
  /** Canonical public response for shared widgets; absent only on the explicit legacy backend. */
  publicDashboard?: MemberDashboard;
};
/** The member shell's selected event (`event-selection.ts`); without one, the configured camp year. */
export type MemberShellScope = EventSelectionScope | undefined;

export interface MemberPortalDomain {
  getOnboarding(scope?: MemberShellScope): Promise<MemberBootstrap>;
  getContext(scope?: MemberShellScope): Promise<MemberContext>;
  getDashboard(scope?: MemberShellScope): Promise<Dashboard>;
  /** The camp's published events, for the member shell's event picker. */
  listPublishedEvents(): Promise<EventSummary[]>;
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function playaosMemberPortal(getClient: () => PlayaOSClient): MemberPortalDomain {
  return {
    getOnboarding: (scope) => getClient().members.bootstrap(scope),
    listPublishedEvents: () => getClient().events.list({ status: "published" }),
    async getContext(scope) {
      const data = await getClient().members.bootstrap(scope);
      const profile = data.profile;
      const attendance = data.campYear?.attendanceResponse;
      return {
        onboarding: data,
        profile: {
          name: profile.name,
          email: profile.email ?? "",
          role: profile.role,
          is_developer: profile.isDeveloper,
          first_name: profile.firstName,
          last_name: profile.lastName,
          phone: profile.phone,
          emergency_contact_name: profile.emergencyContactName,
          emergency_contact_phone: profile.emergencyContactPhone,
          dietary_restrictions: profile.dietaryRestrictions,
          tshirt_size: profile.tshirtSize,
          profile_photo_path: profile.profilePhotoPath,
          onboarding_password_done: profile.onboardingPasswordDone,
        },
        campYear: data.campYear
          ? {
              transport_mode: data.campYear.transportMode,
              attendance_response: attendance && isValidAttendanceResponse(attendance) ? attendance : null,
              shelter_wizard_done: data.campYear.shelterWizardDone,
            }
          : null,
        shelterAssignmentData: data.confirmedShelterAssignment,
        unsignedDocs: data.unsignedDocuments.map((document) => ({
          id: document.id,
          name: document.name,
          description: document.description,
          file_path: document.filePath,
          external_url: document.externalUrl,
          html_content:
            typeof document.content === "string"
              ? sanitizeContractHtml(document.content)
              : document.content
                ? `<h1>${escapeHtml(document.content.title)}</h1>${document.content.sections.map((section) => `<section><h2>${escapeHtml(section.heading)}</h2><p>${section.format === "html" ? sanitizeContractHtml(section.body) : escapeHtml(section.body).replace(/\n/g, "<br />")}</p></section>`).join("")}`
                : null,
        })),
        brokenDocCount: 0,
        errors: { profile: null, campYear: null, shelterIds: null, shelterAssignment: null },
      };
    },
    async getDashboard(scope) {
      const [data, cmsOnboardingSteps] = await Promise.all([
        getClient().members.dashboard(scope),
        getOnboardingSteps(),
      ]);
      const profile = data.profile;
      return {
        publicDashboard: data,
        profile: {
          name: profile.name,
          email: profile.email ?? "",
          first_name: profile.firstName,
          playa_name: profile.playaName,
          home_city: profile.homeCity,
          bio: profile.bio,
          profile_photo_path: profile.profilePhotoPath,
          referral_code: profile.referralCode,
          dietary_restrictions: profile.dietaryRestrictions,
          other_allergies: profile.otherAllergies,
          has_epipen: profile.hasEpipen,
        },
        yearsAttended: data.yearsAttended,
        upcomingShiftCount: data.upcomingShiftCount,
        importantDates: data.importantDates,
        pendingDocuments: data.pendingDocuments,
        upcomingMeetings: data.upcomingMeetings.map((meeting) => ({
          id: meeting.id,
          title: meeting.title,
          is_mandatory: meeting.isMandatory,
          earliest_date: meeting.earliestDate,
          has_rsvped: meeting.hasRsvped,
        })),
        gateStatuses: checkAllGates(data.gateInput),
        onboardingStatus: {
          pay_dues: data.gateInput.hasPaidBaseDues,
          pay_rv_dues: data.gateInput.hasPaidRvDues,
          owns_rv_shelter: data.gateInput.ownsRvShelter,
          has_shelter: data.hasShelterAssignment,
        },
        campSettings: data.campSettings,
        cmsOnboardingSteps,
      };
    },
  };
}

export function buildMemberPortalDomain(
  getClient: () => PlayaOSClient,
  backend: PlayaosBackend = resolveBackend("member_portal"),
): MemberPortalDomain {
  if (backend === "playaos") return playaosMemberPortal(getClient);
  return {
    async getOnboarding() {
      throw new Error("Canonical onboarding is only available with the PlayaOS backend");
    },
    async getContext() {
      const supabase = await createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user.id) throw new AuthError();
      return loadMemberContext(supabase, session.user.id, new Date().getFullYear());
    },
    getDashboard: () => loadLegacyMemberDashboard(),
    // The legacy backend has no events; its shell always reads the clock year.
    listPublishedEvents: async () => [],
  };
}
