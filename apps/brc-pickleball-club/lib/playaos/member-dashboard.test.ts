import { createClient, type MemberBootstrap, type MemberDashboard } from "@playaos/api-client";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
import { readMemberHome, projectDashboardGates } from "./member-dashboard";
import { projectMemberDues, duesAmount } from "./member-dues";
import type { BrcMemberContext } from "./member-context";
const profile = {
  id: "self",
  firstName: "Jane",
  lastName: "Camper",
  name: "Jane Camper",
  email: "jane@example.test",
  role: "member",
  isDeveloper: false,
  phone: null,
  emergencyContactName: null,
  emergencyContactPhone: null,
  dietaryRestrictions: null,
  tshirtSize: null,
  profilePhotoPath: null,
  onboardingPasswordDone: true,
  playaName: null,
  homeCity: null,
  bio: null,
  referralCode: null,
  otherAllergies: null,
  hasEpipen: null,
};
const bootstrap: MemberBootstrap = {
  year: 2031,
  eventId: null,
  profile,
  campYear: null,
  confirmedShelterAssignment: null,
  unsignedDocuments: [],
  gates: {
    year: 2031,
    eventId: null,
    steps: [
      { id: "profile", status: "complete", skippable: false, requirements: [] },
      { id: "documents", status: "pending", skippable: false, requirements: [] },
    ],
    nextGate: "documents",
    remainingCount: 1,
    totalCount: 2,
  },
};
const dashboard: MemberDashboard = {
  year: 2031,
  eventId: null,
  profile,
  gateInput: {
    hasPaidBaseDues: false,
    hasPaidRvDues: false,
    ownsRvShelter: false,
    hasSignedWaiver: false,
    arrivalDate: null,
    departureDate: null,
    rvLengthFt: null,
    rvAmperage: null,
    name: null,
    phone: null,
    emergencyContactName: null,
    emergencyContactPhone: null,
    dietaryRestrictions: null,
    tshirtSize: null,
    transportMode: null,
    isAdmin: false,
    hasInterviewerSetup: false,
    hasProfilePhoto: false,
  },
  pendingDocuments: [{ id: "doc", name: "Liability waiver" }],
  hasShelterAssignment: false,
  upcomingShiftCount: 2,
  importantDates: [],
  upcomingMeetings: [],
  campSettings: {},
  yearsAttended: [2030],
};
const overview = {
  year: 2031,
  eventId: null,
  duesStatus: {
    hasPaidBaseDues: false,
    hasPaidRvDues: false,
    ownsRvShelter: false,
    rvAmperage: null,
    rvType: null,
    totalPaid: 0,
  },
  payments: [],
  donationWidgetId: null,
};
function ctx(): BrcMemberContext {
  return {
    claims: { orgId: "camp", profileId: "self", role: "member" },
    session: { accessToken: "actor-token", expiresAt: "2099-01-01" },
    client: createClient({ baseUrl: "https://api.example.test", apiKey: "pk_test" }).withMember("actor-token"),
  };
}
function serve(overrides: Record<string, unknown> = {}) {
  const replies: Record<string, unknown> = {
    "/api/v1/org": { id: "camp", configuredActiveCampYear: 2031 },
    "/api/v1/members/me/dashboard": dashboard,
    "/api/v1/members/me/bootstrap": bootstrap,
    "/api/v1/dues": {
      data: [
        { userId: "self", year: 2031, paymentStatus: "unpaid", amountOwed: "100", amountPaid: "0", balance: "100" },
      ],
      nextCursor: null,
    },
    "/api/v1/members/me/payment-overview": overview,
    ...overrides,
  };
  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    expect(new Headers(init?.headers).get("X-PlayaOS-Member-Token")).toBe("actor-token");
    const reply = replies[new URL(url).pathname];
    if (reply instanceof Error) throw reply;
    return new Response(JSON.stringify(reply), { status: 200 });
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
afterEach(() => vi.unstubAllGlobals());
it("uses bound self reads and configured year rather than a clock year", async () => {
  const fetcher = serve();
  const home = await readMemberHome(ctx());
  expect(home.year).toBe(2031);
  expect(home.dashboard?.profile.id).toBe("self");
  expect(home.dues?.payableAmount).toBe(100);
  expect(fetcher.mock.calls.some(([url]) => url.includes("/dues?userId=self&year=2031"))).toBe(true);
  expect(projectDashboardGates(bootstrap).next).toEqual({ label: "Review camp documents", href: "/member/onboarding" });
});
it("preserves partial dashboard failures without fabricating preparation or dues completion", async () => {
  serve({
    "/api/v1/members/me/dashboard": new Error("Offline"),
    "/api/v1/members/me/bootstrap": new Error("Offline"),
    "/api/v1/members/me/payment-overview": new Error("Offline"),
  });
  const home = await readMemberHome(ctx());
  expect(home.dashboard).toBeNull();
  expect(home.bootstrap).toBeNull();
  expect(home.dues).toBeNull();
});
it("rejects mismatching actor/year and does not fetch records without a configured year", async () => {
  serve({
    "/api/v1/members/me/dashboard": { ...dashboard, profile: { ...profile, id: "another" } },
    "/api/v1/members/me/bootstrap": { ...bootstrap, year: 2030 },
    "/api/v1/members/me/payment-overview": { ...overview, year: 2030 },
  });
  expect(await readMemberHome(ctx())).toMatchObject({ dashboard: null, bootstrap: null, dues: null });
  const fetcher = serve({ "/api/v1/org": { id: "camp", activeCampYear: 2026, configuredActiveCampYear: null } });
  expect(await readMemberHome(ctx())).toMatchObject({ dashboard: null, bootstrap: null, dues: null, year: null });
  expect(fetcher).toHaveBeenCalledOnce();
});
it("links the API-selected shelter gate to the canonical onboarding route without inventing completion", () => {
  const projected = projectDashboardGates({
    ...bootstrap,
    gates: {
      ...bootstrap.gates,
      nextGate: "shelter",
      steps: [{ id: "shelter", status: "pending", skippable: false, requirements: [] }],
    },
  });
  expect(projected.next).toEqual({ label: "Confirm shelter arrangements", href: "/member/onboarding" });
  expect(projected.items[0]?.status).toBe("pending");
  expect(projected.items[0]?.href).toBe("/member/onboarding");
});
it.each([null, "", "not-a-number", "Infinity"])("keeps unknown money unavailable (%s)", (value) =>
  expect(duesAmount(value)).toBeNull(),
);
it("never infers paid from zero balance and preserves real history", () => {
  const result = projectMemberDues(
    [{ userId: "self", year: 2031, paymentStatus: null, amountOwed: null, amountPaid: null, balance: "0" }],
    {
      ...overview,
      payments: [{ id: "p", amount: 12, paymentMethod: "card", paymentStatus: "pending", paymentDate: null }],
    },
    2031,
  );
  expect(result.data.items[0]).toMatchObject({ status: "unknown", amountOwed: null, amountPaid: null, balance: 0 });
  expect(result.data.totalPaid).toBeNull();
  expect(result.data.history).toHaveLength(1);
  expect(result.payableAmount).toBe(0);
});

it("does not invent financial totals from absent dues rows when real payment history exists", () => {
  const history = [
    { id: "paid-history", amount: 80, paymentMethod: "card", paymentStatus: "succeeded", paymentDate: "2031-01-01" },
  ];
  const projected = projectMemberDues([], { ...overview, payments: history }, 2031);
  expect(projected.data.items).toEqual([]);
  expect(projected.data.totalPaid).toBeNull();
  expect(projected.payableAmount).toBeNull();
  expect(projected.data.history).toEqual(history);
});
it("preserves complete and pending API gate statuses and omits not-applicable steps", () => {
  const projected = projectDashboardGates({
    ...bootstrap,
    gates: {
      ...bootstrap.gates,
      steps: [
        { id: "profile", status: "complete", skippable: false, requirements: [] },
        { id: "documents", status: "pending", skippable: false, requirements: [] },
        { id: "shelter", status: "not_applicable", skippable: true, requirements: [] },
      ],
    },
  });
  expect(projected.items.map(({ id, status }) => ({ id, status }))).toEqual([
    { id: "profile", status: "complete" },
    { id: "documents", status: "pending" },
  ]);
});

it.each(["attendance", "account", "shelter"] as const)(
  "links pending %s gates to the real onboarding route",
  (gate) => {
    const projected = projectDashboardGates({
      ...bootstrap,
      gates: {
        ...bootstrap.gates,
        nextGate: gate,
        steps: [{ id: gate, status: "pending", skippable: false, requirements: [] }],
      },
    });
    expect(projected.next?.href).toBe("/member/onboarding");
    expect(projected.items[0]).toMatchObject({ id: gate, status: "pending", href: "/member/onboarding" });
  },
);
