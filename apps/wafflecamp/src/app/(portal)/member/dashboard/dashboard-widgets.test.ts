import { afterEach, describe, expect, it, vi } from "vitest";

import { checkAllGates } from "@/lib/gates";
import type { MemberPortalDomain } from "@/lib/playaos";

import { dashboardDisplayData, dashboardWidgets } from "./dashboard-widgets";

function dashboard(): Awaited<ReturnType<MemberPortalDomain["getDashboard"]>> {
  return {
    profile: {
      name: "Jane Doe",
      email: "jane@example.com",
      first_name: "Jane",
      playa_name: "Spark",
      home_city: "Oakland",
      bio: "Hello",
      profile_photo_path: "/photo.jpg",
      referral_code: "invite",
      dietary_restrictions: ["vegan"],
      other_allergies: null,
      has_epipen: false,
    },
    yearsAttended: [2027],
    upcomingShiftCount: 2,
    importantDates: [{ id: "date", title: "Camp opens", date: "2027-08-20" }],
    pendingDocuments: [{ id: "waiver", name: "Camp agreement" }],
    upcomingMeetings: [
      { id: "meeting", title: "Orientation", is_mandatory: true, earliest_date: "2027-08-01", has_rsvped: false },
    ],
    gateStatuses: checkAllGates({}),
    onboardingStatus: { pay_dues: true, pay_rv_dues: false, owns_rv_shelter: false, has_shelter: false },
    campSettings: { whatsapp_invite_url: "https://example.com/chat" },
    cmsOnboardingSteps: [],
  };
}

describe("Wafflecamp dashboard widget adapter", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("links the Camp List suggestion to NEXT_PUBLIC_CAMP_LIST_URL and omits it when unset", () => {
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", "https://camp-list.example.com");
    const suggestion = () =>
      dashboardWidgets(dashboard()).gettingStarted?.suggestions?.find((i) => i.id === "browse_camp_list");
    expect(suggestion()).toMatchObject({ href: "https://camp-list.example.com", external: true });
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", undefined);
    expect(suggestion()).toBeUndefined();
  });

  it("preserves host checklist statuses, optional RV dues and document destinations", () => {
    const data = dashboard();
    let items = dashboardWidgets(data).gettingStarted?.items;
    expect(items?.find((item) => item.id === "pay_dues")?.status).toBe("complete");
    expect(items?.some((item) => item.id === "pay_rv_dues")).toBe(false);
    expect(items?.find((item) => item.id === "doc_waiver")).toMatchObject({
      status: "incomplete",
      href: "/member/documents",
    });
    data.onboardingStatus.owns_rv_shelter = true;
    items = dashboardWidgets(data).gettingStarted?.items;
    expect(items?.find((item) => item.id === "pay_rv_dues")).toMatchObject({
      status: "incomplete",
      href: "/member/pay-rv-fees",
    });
  });

  it("uses configured CMS suggestions without replacing required tasks", () => {
    const data = dashboard();
    data.cmsOnboardingSteps = [
      {
        stepId: "custom",
        title: "Camp guide",
        tier: "optional",
        actionUrl: "https://example.com/guide",
        isExternal: true,
      },
    ];
    const widgets = dashboardWidgets(data);
    expect(widgets.gettingStarted?.suggestions).toEqual([expect.objectContaining({ id: "custom", external: true })]);
    expect(widgets.gettingStarted?.items.some((item) => item.id === "pay_dues")).toBe(true);
  });

  it("preserves explicit readiness statuses and hides completed checklists", () => {
    const data = dashboard();
    data.gateStatuses.overallReadiness = 73;
    data.gateStatuses.photo.requirements = [{ id: "photo", label: "Photo review", status: "pending" }];
    expect(dashboardWidgets(data).readiness).toMatchObject({
      percent: 73,
      sections: expect.arrayContaining([
        expect.objectContaining({ id: "photo", items: [expect.objectContaining({ status: "pending" })] }),
      ]),
    });
    data.onboardingStatus.has_shelter = true;
    data.pendingDocuments = [];
    data.gateStatuses.overallReadiness = 100;
    expect(dashboardWidgets(data)).toEqual({ gettingStarted: undefined, readiness: undefined });
  });

  it("pins every in-app href to the page's scope; external links and the unscoped page stay as they are (r4563980042)", () => {
    const data = dashboard();
    data.onboardingStatus.owns_rv_shelter = true;
    data.gateStatuses.photo.requirements = [
      { id: "photo", label: "Photo review", status: "pending", actionUrl: "/member/profile" },
    ];
    data.cmsOnboardingSteps = [
      { stepId: "guide", title: "Guide", tier: "optional", actionUrl: "https://example.com/guide", isExternal: true },
    ];
    const scoped = dashboardWidgets(data, { eventId: "event-a", year: 2031 });
    const hrefs = [
      ...(scoped.gettingStarted?.items ?? []),
      ...(scoped.readiness?.sections.flatMap((section) => section.items) ?? []),
    ]
      .map((entry) => entry.href)
      .filter((href): href is string => href?.startsWith("/") ?? false);
    expect(hrefs).toContain("/member/pay-rv-fees?eventId=event-a&year=2031");
    expect(hrefs).toContain("/member/documents?eventId=event-a&year=2031");
    expect(hrefs.filter((href) => !href.includes("eventId=event-a"))).toEqual([]);
    expect(scoped.gettingStarted?.suggestions).toEqual([
      expect.objectContaining({ id: "guide", href: "https://example.com/guide" }),
    ]);
    expect(dashboardWidgets(data).gettingStarted?.items.find((item) => item.id === "pay_rv_dues")?.href).toBe(
      "/member/pay-rv-fees",
    );
  });

  it("translates only actual legacy display values and never fabricates gate decisions", () => {
    const result = dashboardDisplayData(dashboard());
    expect(result.profile).toMatchObject({ firstName: "Jane", playaName: "Spark", profilePhotoPath: "/photo.jpg" });
    expect(result.upcomingMeetings[0]).toMatchObject({ isMandatory: true, hasRsvped: false });
    expect(result).not.toHaveProperty("gateInput");
    expect(result).not.toHaveProperty("year");
  });
});
