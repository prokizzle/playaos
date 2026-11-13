import { ApiClientError, createClient, type MemberBootstrap, type MemberDashboard } from "@playaos/api-client";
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

const EVENT_A = "33333333-3333-4333-8333-333333333333";

it("reads the selected event's home, held to the event's own year (playa-0i3qp.11.109)", async () => {
  const fetcher = serve({
    "/api/v1/members/me/dashboard": { ...dashboard, year: 2032 },
    "/api/v1/members/me/bootstrap": { ...bootstrap, year: 2032, gates: { ...bootstrap.gates, year: 2032 } },
  });
  const home = await readMemberHome(ctx(), { eventId: EVENT_A });
  expect(home.dashboard?.year).toBe(2032);
  expect(home.bootstrap?.year).toBe(2032);
  const scoped = fetcher.mock.calls
    .map(([url]) => new URL(url))
    .filter((url) => url.searchParams.get("eventId") === EVENT_A)
    .map((url) => url.pathname)
    .sort();
  expect(scoped).toEqual(["/api/v1/members/me/bootstrap", "/api/v1/members/me/dashboard"]);
  // Dues stay on the configured camp year.
  expect(fetcher.mock.calls.some(([url]) => url.includes("/dues?userId=self&year=2031"))).toBe(true);
});

it("lets the event-scope errors reach the page and keeps other failures as unavailable (playa-0i3qp.11.109)", async () => {
  serve();
  const c = ctx();
  const required = new ApiClientError(409, "EVENT_REQUIRED", "Year 2031 matches more than one event");
  vi.spyOn(c.client.members, "dashboard").mockRejectedValue(required);
  vi.spyOn(c.client.members, "bootstrap").mockRejectedValue(required);
  await expect(readMemberHome(c)).rejects.toBe(required);

  const missing = new ApiClientError(404, "NOT_FOUND", "Event not found");
  vi.spyOn(c.client.members, "dashboard").mockRejectedValue(missing);
  vi.spyOn(c.client.members, "bootstrap").mockRejectedValue(missing);
  await expect(readMemberHome(c, { eventId: EVENT_A })).rejects.toBe(missing);
  // Unscoped, a 404 is an unavailable widget as before.
  expect(await readMemberHome(c)).toMatchObject({ dashboard: null, bootstrap: null });
});

it("reads the selected event's home without a configured camp year, leaving dues unavailable (playa-0i3qp.11.109)", async () => {
  const fetcher = serve({
    "/api/v1/org": { id: "camp", configuredActiveCampYear: null },
    "/api/v1/members/me/dashboard": { ...dashboard, year: 2032 },
    "/api/v1/members/me/bootstrap": { ...bootstrap, year: 2032, gates: { ...bootstrap.gates, year: 2032 } },
  });
  const home = await readMemberHome(ctx(), { eventId: EVENT_A });
  expect(home.dashboard?.year).toBe(2032);
  expect(home.bootstrap?.year).toBe(2032);
  expect(home.dues).toBeNull();
  expect(fetcher.mock.calls.some(([url]) => new URL(url).pathname === "/api/v1/dues")).toBe(false);
});

// The home's checklist describes the gates of the event its bootstrap read (#2510 review). A bare
// /member/onboarding link resolves from the cookie instead, which another tab, or a link not yet
// remembered, may point at another event: the preparation page would then show other gates.
it("links each gate to the onboarding of the event whose gates the home showed", () => {
  const projected = projectDashboardGates({
    ...bootstrap,
    eventId: EVENT_A,
    gates: { ...bootstrap.gates, eventId: EVENT_A },
  });
  const href = `/member/onboarding?eventId=${EVENT_A}&year=2031`;
  expect(projected.next).toEqual({ label: "Review camp documents", href });
  expect(projected.items.map((item) => item.href)).toEqual([href, href]);
});
