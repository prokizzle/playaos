import type { DashboardChecklistItem, DashboardChecklistSection, MemberDashboardProps } from "@playaos/ui-kit";

import { getCampListUrl } from "@/lib/camp-list/config";
import type { MemberPortalDomain } from "@/lib/playaos";
import { type EventSelectionScope, hrefInScope } from "@/lib/playaos/event-selection";

type Dashboard = Awaited<ReturnType<MemberPortalDomain["getDashboard"]>>;

/** Only translate display fields on the explicitly selected legacy backend. */
export function dashboardDisplayData(data: Dashboard) {
  const { profile } = data;
  return {
    profile: {
      name: profile.name,
      firstName: profile.first_name || profile.name?.split(" ")[0] || "",
      email: profile.email,
      playaName: profile.playa_name,
      homeCity: profile.home_city,
      bio: profile.bio,
      profilePhotoPath: profile.profile_photo_path,
    },
    yearsAttended: data.yearsAttended,
    upcomingShiftCount: data.upcomingShiftCount,
    importantDates: data.importantDates ?? [],
    pendingDocuments: data.pendingDocuments,
    upcomingMeetings: data.upcomingMeetings.map((meeting) => ({
      id: meeting.id,
      title: meeting.title,
      isMandatory: meeting.is_mandatory,
      earliestDate: meeting.earliest_date,
      hasRsvped: meeting.has_rsvped,
    })),
  };
}

/** Preserve Wafflecamp's supplemental checklist; portal entry gates remain API-owned in the layout. */
/**
 * The dashboard's checklist widgets. `scope` is the one the page was read for: every in-app link is
 * pinned to it (#2522 review, r4563980042), so a click opens the event the page showed. External links
 * and links outside /member are left as they are.
 */
export function dashboardWidgets(
  data: Dashboard,
  scope?: EventSelectionScope,
): Pick<MemberDashboardProps, "gettingStarted" | "readiness"> {
  const pin = <T extends { href?: string }>(entry: T): T =>
    entry.href ? { ...entry, href: hrefInScope(entry.href, scope) } : entry;
  const { onboardingStatus: status, gateStatuses: gates, campSettings: settings, cmsOnboardingSteps } = data;
  const item = (
    id: string,
    label: string,
    description: string,
    complete: boolean,
    href: string,
    actionLabel: string,
  ): DashboardChecklistItem => ({
    id,
    label,
    description,
    status: complete ? "complete" : "incomplete",
    href,
    actionLabel,
  });
  const items = [
    item(
      "pay_dues",
      "Pay Your Dues",
      "Sliding scale dues. Secures your spot on the roster.",
      status.pay_dues,
      "/member/pay-dues",
      "Pay Now",
    ),
    ...(status.owns_rv_shelter
      ? [
          item(
            "pay_rv_dues",
            "Pay RV Placement Fee",
            "Required for all RV/trailer owners to secure your hookup spot.",
            status.pay_rv_dues,
            "/member/pay-rv-fees",
            "Pay Now",
          ),
        ]
      : []),
    item(
      "set_up_shelter",
      "Set Up Your Shelter",
      "Choose your shelter type and configure your sleeping setup.",
      status.has_shelter,
      "/member/shelter",
      "Set Up",
    ),
    ...data.pendingDocuments.map((doc) =>
      item(
        `doc_${doc.id}`,
        `Sign: ${doc.name}`,
        "This document requires your signature.",
        false,
        "/member/documents",
        "Sign",
      ),
    ),
  ];
  const defaults: DashboardChecklistItem[] = [
    {
      id: "join_whatsapp",
      label: "Join Camp WhatsApp",
      description: "Chat with campmates, share resources, and get important updates.",
      href: settings.whatsapp_invite_url,
      actionLabel: "Join",
      external: true,
      status: "incomplete",
    },
    {
      id: "read_meownual",
      label: "Read the Meownual",
      description: "Our operations guide — everything you need to know.",
      href: "/member/documents",
      actionLabel: "Read",
      status: "incomplete",
    },
    {
      id: "follow_instagram",
      label: "Follow Us on Instagram",
      description: "Stay connected with @wafflesandhouse.",
      href: settings.instagram_url,
      actionLabel: "Follow",
      external: true,
      status: "incomplete",
    },
    {
      id: "browse_camp_list",
      label: "Browse Camp List",
      description: "Community classifieds — find gear, share resources, and connect with campmates.",
      href: getCampListUrl() ?? undefined,
      actionLabel: "Browse",
      external: true,
      status: "incomplete",
    },
  ];
  const suggestions: DashboardChecklistItem[] = cmsOnboardingSteps?.length
    ? cmsOnboardingSteps.map((step) => ({
        id: step.stepId,
        label: step.title,
        description: step.description ?? undefined,
        href: step.actionUrl ?? undefined,
        actionLabel: step.actionLabel ?? undefined,
        external: step.isExternal ?? false,
        status: "incomplete",
      }))
    : defaults;
  const sectionLabels = {
    active: "Account Status",
    photo: "Profile Photo",
    profile: "Profile Completion",
    shift: "Shift Eligibility",
    shelter: "Shelter Placement",
    admin: "Admin Setup",
  } as const;
  const sections: DashboardChecklistSection[] = (Object.keys(sectionLabels) as Array<keyof typeof sectionLabels>).map(
    (id) => ({
      id,
      title: sectionLabels[id],
      items: gates[id].requirements.map((requirement) => ({
        id: requirement.id,
        label: requirement.label,
        status: requirement.status,
        href: requirement.actionUrl,
        actionLabel: requirement.actionLabel || "Complete",
        external: requirement.actionUrl?.startsWith("http"),
      })),
    }),
  );
  return {
    gettingStarted: items.every((entry) => entry.status === "complete")
      ? undefined
      : { items: items.map(pin), suggestions: suggestions.filter((entry) => entry.href).map(pin) },
    readiness:
      gates.overallReadiness < 100
        ? {
            percent: gates.overallReadiness,
            sections: sections.map((section) => ({ ...section, items: section.items.map(pin) })),
          }
        : undefined,
  };
}
