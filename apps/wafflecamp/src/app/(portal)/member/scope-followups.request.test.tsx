import type { ReactElement } from "react";

import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * playa-0i3qp.11.140: what each member reader moved onto the shell's selected event sends to the
 * PlayaOS API. Real pages, real actions, real domains, the real scope loader and the real api-client;
 * only `fetch` is stubbed, against a test origin that refuses any other host.
 *
 * Every "no selection" row names what main sends and asserts exactly that query. No route is assumed
 * to read "no scope" as the configured year: /important-dates and /meetings list every year without
 * one, so those pages keep sending main's `year`.
 */

const API_ORIGIN = "http://playaos.test";
const CONFIGURED_YEAR = 2027;
const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";

interface Sent {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
}

/** An API error to answer `path` with, optionally only for requests scoped to `eventId`. */
interface Failure {
  path: string;
  status: number;
  code: string;
  eventId?: string;
}

const h = vi.hoisted(() => ({
  selection: vi.fn(),
  role: "member",
  paidDues: true,
  /** The year the API resolves for the selected event now (the bootstrap's year). */
  eventYear: 2031,
  events: [] as unknown[],
  importantDates: [] as unknown[],
  /** The rows `GET /members` lists, by role. */
  directory: [] as {
    id: string;
    name: string;
    role: string;
    attendanceResponse?: string;
    yearsAttended?: number[];
  }[],
  /** The selected event has no dates and no year mapping: the bootstrap resolves it only with a year (else 400). */
  undatedEvent: false,
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos", resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: h.selection }));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: async () => "member-token" }));
// As in member-pages-requests.test.tsx: jsdom defines `window`, so only the key's server-only guard
// is bypassed; the key still comes from the stubbed env.
vi.mock("@/lib/playaos/env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/playaos/env")>()),
  getPlayaosApiKey: () => process.env.PLAYAOS_API_KEY ?? "",
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => {
    throw new Error("LEGACY_PATH");
  },
}));
vi.mock("@/lib/cms", () => ({ getOnboardingSteps: async () => [] }));
vi.mock("@/lib/cache", () => ({ invalidate: new Proxy({}, { get: () => () => undefined }) }));
vi.mock("@/lib/analytics", () => ({
  EVENTS: new Proxy({}, { get: (_target, key) => String(key) }),
  identifyFromDb: () => undefined,
  track: () => undefined,
}));

import { ScopeReloadNotice, ShellScopeMatch } from "@/components/member/shell-scope";

const { default: ImportantDatesPage } = await import("./important-dates/page");
const { default: MeetingsPage } = await import("./meetings/page");
const { default: DirectoryPage } = await import("./directory/page");
const { default: ShiftsPage } = await import("./shifts/page");
const { default: PackOrganizerPage } = await import("./pack-organizer/page");
const { default: BinDetailPage } = await import("./pack-organizer/[id]/page");
const { default: ProfilePage } = await import("./profile/page");
const { default: SummerCampPage } = await import("./summer-camp/page");
const { default: ReferralsPage } = await import("./referrals/page");
const { default: MemberDetailPage } = await import("./directory/[id]/page");
const { default: PlayaPage } = await import("./playa/page");
const { saveMemberProfile } = await import("./profile/profile-editor-actions");
const { SelfProfileForm } = await import("./profile/self-profile-form");

/** The first element of `type` in a server component's returned tree. */
function findElement(node: unknown, type: unknown): ReactElement | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, type);
      if (found) return found;
    }
    return null;
  }
  if (!node || typeof node !== "object" || !("props" in node)) return null;
  const element = node as ReactElement<{ children?: unknown }>;
  if (element.type === type) return element;
  return findElement(element.props.children, type);
}

async function editorDates(): Promise<unknown> {
  const editor = findElement(await ProfilePage(), SelfProfileForm) as ReactElement<{ eventDates: unknown }> | null;
  if (!editor) throw new Error("ProfilePage rendered no SelfProfileForm");
  return editor.props.eventDates;
}

const EVENT_SUMMARY = { name: "A", status: "published", timezone: null };

const MEMBER_ID = "33333333-3333-4333-8333-333333333333";
const GATE_INPUT = {
  hasPaidBaseDues: true,
  hasPaidRvDues: true,
  ownsRvShelter: false,
  hasSignedWaiver: true,
  arrivalDate: null,
  departureDate: null,
  rvLengthFt: null,
  rvAmperage: null,
  name: "Member",
  phone: null,
  emergencyContactName: null,
  emergencyContactPhone: null,
  dietaryRestrictions: null,
  tshirtSize: null,
  transportMode: null,
  isAdmin: false,
  hasInterviewerSetup: false,
  hasProfilePhoto: true,
};
const PROFILE = { id: MEMBER_ID, name: "Member", email: "m@example.com", referredByUserId: null };

function respond(method: string, path: string, query: Record<string, string>): unknown {
  const key = `${method} ${path}`;
  if (key === "GET /members/me") return { id: MEMBER_ID, email: "m@example.com", name: "Member", role: h.role };
  if (key === "GET /org") return { activeCampYear: CONFIGURED_YEAR, configuredActiveCampYear: CONFIGURED_YEAR };
  if (key === "GET /events") return h.events;
  if (key === "GET /important-dates") return h.importantDates;
  if (key === "GET /meetings") return { data: [], nextCursor: null };
  if (key === "GET /members/me/dashboard") {
    return {
      profile: PROFILE,
      yearsAttended: [],
      upcomingShiftCount: 0,
      importantDates: [],
      pendingDocuments: [],
      upcomingMeetings: [],
      gateInput: { ...GATE_INPUT, hasPaidBaseDues: h.paidDues },
      hasShelterAssignment: false,
      campSettings: {},
    };
  }
  if (key === "GET /members") {
    const data = h.directory.filter((row) => row.role === query.role);
    return { data, total: data.length };
  }
  if (key === "GET /members/shifts/view") {
    return { year: 2031, eventId: query.eventId ?? null, arrivalDate: null, departureDate: null, shifts: [] };
  }
  if (key === "GET /packing") return { items: [], year: query.eventId ? 2031 : CONFIGURED_YEAR };
  if (key === "GET /packing/containers") {
    return { year: Number(query.year), containers: [{ id: "bin-1", name: "Bin", type: "other", itemCount: 0 }] };
  }
  if (key === "GET /packing/placements") return { year: Number(query.year), items: [] };
  if (key === "GET /members/me/profile") {
    return { profile: PROFILE, campYear: null, yearsAttended: [], year: 2031, eventId: query.eventId ?? null };
  }
  if (key === "PATCH /members/me/profile") return { ok: true };
  if (key === "GET /members/me/bootstrap") return { year: h.eventYear, eventId: query.eventId ?? null };
  if (key === "GET /summer-camp/events") return [];
  throw new Error(`Unexpected PlayaOS request in test: ${key}`);
}

let sent: Sent[] = [];
let failure: Failure | null = null;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      if (url.origin !== API_ORIGIN) throw new Error(`Refused request to ${url.origin}`);
      const method = init?.method ?? "GET";
      const path = url.pathname.replace(/^\/api\/v1/, "");
      const query = Object.fromEntries(url.searchParams);
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      sent.push({ method, path, query, body });
      if (h.undatedEvent && path === "/members/me/bootstrap" && query.eventId && !query.year) {
        return json(400, { error: "VALIDATION_ERROR", code: "VALIDATION_ERROR" });
      }
      const eventId = query.eventId ?? (body as { eventId?: string } | undefined)?.eventId;
      if (failure && failure.path === path && (failure.eventId === undefined || failure.eventId === eventId)) {
        // The API's error body (`parseError` in @playaos/api-client).
        return json(failure.status, { error: failure.code, code: failure.code });
      }
      return json(200, respond(method, path, query));
    }),
  );
}

/** The queries of the GET requests to `path`, in order. */
function reads(path: string): Record<string, string>[] {
  return sent.filter((r) => r.method === "GET" && r.path === path).map((r) => r.query);
}

const SELECTIONS = {
  none: { kind: "none" },
  linkedA: { kind: "event", eventId: EVENT_A, source: "link" },
  linkedPair: { kind: "event", eventId: EVENT_A, source: "link", year: 2031 },
  rememberedB: { kind: "event", eventId: EVENT_B, source: "cookie", year: 2031 },
} as const;

function select(selection: keyof typeof SELECTIONS) {
  h.selection.mockResolvedValue(SELECTIONS[selection]);
}

beforeEach(() => {
  sent = [];
  failure = null;
  h.role = "member";
  h.paidDues = true;
  h.eventYear = 2031;
  h.events = [];
  h.importantDates = [];
  h.directory = [];
  h.undatedEvent = false;
  select("none");
  vi.stubEnv("PLAYAOS_API_BASE_URL", API_ORIGIN);
  vi.stubEnv("PLAYAOS_API_KEY", "test-api-key");
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_ORG_SLUG", "camp");
  stubFetch();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const NOT_FOUND = { digest: expect.stringContaining("404") };

describe("important dates", () => {
  it("a failed read in A (503) reaches the error boundary, never a page with no scope (r4563980113)", async () => {
    select("linkedA");
    failure = { path: "/important-dates", status: 503, code: "UNAVAILABLE" };
    await expect(ImportantDatesPage()).rejects.toThrow();
  });

  it("no selection: GET /org, then /important-dates?year=<configured>, as on main (never unscoped)", async () => {
    await ImportantDatesPage();
    expect(reads("/org")).toHaveLength(1);
    expect(reads("/important-dates")).toEqual([{ year: String(CONFIGURED_YEAR) }]);
  });

  it("linked pair: /important-dates?eventId=A&year=2031, no configured-year read", async () => {
    select("linkedPair");
    await ImportantDatesPage();
    expect(reads("/important-dates")).toEqual([{ eventId: EVENT_A, year: "2031" }]);
    expect(reads("/org")).toEqual([]);
  });

  it("remembered B refused (400): falls back to main's configured-year read", async () => {
    select("rememberedB");
    failure = { path: "/important-dates", status: 400, code: "VALIDATION_ERROR", eventId: EVENT_B };
    await ImportantDatesPage();
    expect(reads("/important-dates")).toEqual([{ eventId: EVENT_B, year: "2031" }, { year: String(CONFIGURED_YEAR) }]);
  });

  it("a year with several events (409): the reload notice, not the error boundary", async () => {
    failure = { path: "/important-dates", status: 409, code: "EVENT_REQUIRED" };
    expect(((await ImportantDatesPage()) as ReactElement).type).toBe(ScopeReloadNotice);
  });
});

describe("meetings", () => {
  it("no selection: /meetings?year=<configured>&limit=100, as on main (never unscoped)", async () => {
    await MeetingsPage();
    expect(reads("/meetings")).toEqual([{ year: String(CONFIGURED_YEAR), limit: "100" }]);
  });

  it("linked event alone: /meetings?eventId=A, no year added and no configured-year read", async () => {
    select("linkedA");
    await MeetingsPage();
    expect(reads("/meetings")).toEqual([{ eventId: EVENT_A, limit: "100" }]);
    expect(reads("/org")).toEqual([]);
  });

  it("a linked event the API does not show this member (404): not found", async () => {
    select("linkedA");
    failure = { path: "/meetings", status: 404, code: "NOT_FOUND" };
    await expect(MeetingsPage()).rejects.toMatchObject(NOT_FOUND);
  });

  it("a year with several events (409): the reload notice", async () => {
    failure = { path: "/meetings", status: 409, code: "EVENT_REQUIRED" };
    expect(((await MeetingsPage()) as ReactElement).type).toBe(ScopeReloadNotice);
  });
});

describe("directory", () => {
  const LIST = { limit: "100", offset: "0", sortBy: "name", sortOrder: "asc" };
  const all = { searchParams: Promise.resolve({}) };
  const attending = { searchParams: Promise.resolve({ filter: "attending" }) };
  const campers = () => reads("/members").filter((q) => q.role === "member");
  const council = () => reads("/members").filter((q) => q.role === "admin");

  it("no selection: the dues gate and both lists unscoped, exactly as on main", async () => {
    await DirectoryPage(all);
    expect(reads("/members/me/dashboard")).toEqual([{}]);
    expect(campers()).toEqual([{ role: "member", ...LIST }]);
    expect(council()).toEqual([{ role: "admin", ...LIST }]);
  });

  it("linked pair: the gate and the campers in A (its participants, intended); the council stays camp-wide", async () => {
    select("linkedPair");
    await DirectoryPage(all);
    expect(reads("/members/me/dashboard")).toEqual([{ eventId: EVENT_A, year: "2031" }]);
    expect(campers()).toEqual([{ role: "member", eventId: EVENT_A, year: "2031", ...LIST }]);
    expect(council()).toEqual([{ role: "admin", ...LIST }]);
  });

  it("linked event alone: eventId only, no year added", async () => {
    select("linkedA");
    await DirectoryPage(all);
    expect(campers()).toEqual([{ role: "member", eventId: EVENT_A, ...LIST }]);
  });

  it("attendingOnly under A: attending=true with A's scope", async () => {
    select("linkedPair");
    await DirectoryPage(attending);
    expect(campers()).toEqual([{ role: "member", attending: "true", eventId: EVENT_A, year: "2031", ...LIST }]);
  });

  it("profile links stay in the scope the list was read for (#2522 review, r4563613192)", async () => {
    const CAMPER = "44444444-4444-4444-8444-444444444444";
    const COUNCIL = "55555555-5555-4555-8555-555555555555";
    h.directory = [
      { id: CAMPER, name: "Camper One", role: "member" },
      { id: COUNCIL, name: "Council One", role: "admin" },
    ];
    select("linkedPair");
    render((await DirectoryPage(all)) as ReactElement);
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toContain(`/member/directory/${CAMPER}?eventId=${EVENT_A}&year=2031`);
    expect(hrefs).toContain(`/member/directory/${COUNCIL}?eventId=${EVENT_A}&year=2031`);
  });

  it("profile links without a selection stay bare, as on main", async () => {
    const CAMPER = "44444444-4444-4444-8444-444444444444";
    h.directory = [{ id: CAMPER, name: "Camper One", role: "member" }];
    render((await DirectoryPage(all)) as ReactElement);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toContain(
      `/member/directory/${CAMPER}`,
    );
  });

  describe("attendance labels (playa-0i3qp.11.148)", () => {
    const CAMPER = "44444444-4444-4444-8444-444444444444";
    const attendingCamper = { id: CAMPER, name: "Camper One", role: "member", attendanceResponse: "attending" };

    it("under A: the filter names the event and the badges use the server's year for A, not the clock", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
      try {
        select("linkedA");
        h.eventYear = 2027;
        h.events = [{ ...EVENT_SUMMARY, id: EVENT_A, name: "Love Burn", startDate: null, endDate: null }];
        h.directory = [{ ...attendingCamper, yearsAttended: [2025, 2027] }];
        render((await DirectoryPage(all)) as ReactElement);
        expect(screen.getByRole("link", { name: "Attending Love Burn" })).toBeTruthy();
        expect(screen.queryByText(/Attending 2026/)).toBeNull();
        // The attending badge is A's year; 2027 is not repeated as a past year, and the clock year is absent.
        expect(screen.getAllByText("2027")).toHaveLength(1);
        expect(screen.getByText("2025")).toBeTruthy();
        expect(screen.queryByText("2026")).toBeNull();
        expect(reads("/members/me/bootstrap")).toEqual([{ eventId: EVENT_A }]);
      } finally {
        vi.useRealTimers();
      }
    });

    it("under an event missing from the published list: the filter falls back to the server's year", async () => {
      select("linkedPair");
      h.eventYear = 2031;
      h.directory = [attendingCamper];
      render((await DirectoryPage(all)) as ReactElement);
      expect(screen.getByRole("link", { name: "Attending 2031" })).toBeTruthy();
      expect(reads("/members/me/bootstrap")).toEqual([{ eventId: EVENT_A, year: "2031" }]);
    });

    it("no selection: the clock-year label and no bootstrap read, as on main", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
      try {
        h.directory = [attendingCamper];
        render((await DirectoryPage(all)) as ReactElement);
        expect(screen.getByRole("link", { name: "Attending 2026" })).toBeTruthy();
        expect(reads("/members/me/bootstrap")).toEqual([]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  it("a non-participant viewing A: no dues paid in A, so the dues gate, and no camper list is read", async () => {
    select("linkedPair");
    h.paidDues = false;
    render((await DirectoryPage(all)) as ReactElement);
    expect(screen.getByText("Complete your camp investment to access the directory")).toBeTruthy();
    // The gate's pay-dues link keeps the event (r4563980042).
    expect(screen.getByRole("link", { name: /pay camp investment/i })).toHaveAttribute(
      "href",
      `/member/pay-dues?eventId=${EVENT_A}&year=2031`,
    );
    expect(reads("/members/me/dashboard")).toEqual([{ eventId: EVENT_A, year: "2031" }]);
    expect(reads("/members")).toEqual([]);
  });

  it("an admin under A: no dues read, the campers in A", async () => {
    h.role = "admin";
    select("linkedPair");
    await DirectoryPage(all);
    expect(reads("/members/me/dashboard")).toEqual([]);
    expect(campers()).toEqual([{ role: "member", eventId: EVENT_A, year: "2031", ...LIST }]);
  });

  it("a year with several events (409): the reload notice", async () => {
    failure = { path: "/members/me/dashboard", status: 409, code: "EVENT_REQUIRED" };
    expect(((await DirectoryPage(all)) as ReactElement).type).toBe(ScopeReloadNotice);
  });
});

describe("shifts", () => {
  it("no selection: GET /org for the configured year, then /members/shifts/view unscoped, as on main", async () => {
    await ShiftsPage();
    expect(reads("/org")).toHaveLength(1);
    expect(reads("/members/shifts/view")).toEqual([{}]);
  });

  it("linked pair: /members/shifts/view?eventId=A&year=2031, no configured-year read", async () => {
    select("linkedPair");
    await ShiftsPage();
    expect(reads("/members/shifts/view")).toEqual([{ eventId: EVENT_A, year: "2031" }]);
    expect(reads("/org")).toEqual([]);
  });

  it("no selection in a year with several events (409): main's own notice, no event-list read", async () => {
    failure = { path: "/members/shifts/view", status: 409, code: "EVENT_REQUIRED" };
    const page = (await ShiftsPage()) as ReactElement<{ children: ReactElement<{ message: string }> }>;
    // The notice renders inside the shell-scope check, as every view does (#2522 review, r4563613315).
    expect(page.type).toBe(ShellScopeMatch);
    expect(page.props.children.props.message).toContain(String(CONFIGURED_YEAR));
    expect(reads("/events")).toEqual([]);
  });

  it("a selected event answered 409: the reload notice", async () => {
    select("rememberedB");
    failure = { path: "/members/shifts/view", status: 409, code: "EVENT_REQUIRED" };
    expect(((await ShiftsPage()) as ReactElement).type).toBe(ScopeReloadNotice);
  });
});

describe.each([
  ["pack organizer", () => PackOrganizerPage()],
  ["pack organizer bin", () => BinDetailPage({ params: Promise.resolve({ id: "bin-1" }) })],
])("%s", (_name, page) => {
  it("no selection: GET /packing unscoped, then containers and placements for its year, as on main", async () => {
    await page();
    expect(reads("/packing")).toEqual([{}]);
    expect(reads("/packing/containers")).toEqual([{ year: String(CONFIGURED_YEAR) }]);
    expect(reads("/packing/placements")).toEqual([{ year: String(CONFIGURED_YEAR) }]);
  });

  it("linked pair: /packing?eventId=A&year=2031 resolves the year the rest reads (year-granular, .11.64)", async () => {
    select("linkedPair");
    await page();
    expect(reads("/packing")).toEqual([{ eventId: EVENT_A, year: "2031" }]);
    expect(reads("/packing/containers")).toEqual([{ year: "2031" }]);
    expect(reads("/packing/placements")).toEqual([{ year: "2031" }]);
  });

  it("a year with several events (409): the reload notice", async () => {
    failure = { path: "/packing", status: 409, code: "EVENT_REQUIRED" };
    expect(((await page()) as ReactElement).type).toBe(ScopeReloadNotice);
  });
});

describe("profile page", () => {
  it("no selection: /members/me/profile and /important-dates for the active year, as on main", async () => {
    await ProfilePage();
    expect(reads("/members/me/profile")).toEqual([{ year: String(CONFIGURED_YEAR) }]);
    expect(reads("/important-dates")).toEqual([{ year: String(CONFIGURED_YEAR) }]);
  });

  it("linked pair: the profile and the dates in A, no active-year read", async () => {
    select("linkedPair");
    await ProfilePage();
    expect(reads("/members/me/profile")).toEqual([{ eventId: EVENT_A, year: "2031" }]);
    expect(reads("/important-dates")).toEqual([{ eventId: EVENT_A, year: "2031" }]);
    expect(reads("/org")).toEqual([]);
  });

  it("linked event alone: A's year comes from the bootstrap; no year is added to its reads", async () => {
    select("linkedA");
    await ProfilePage();
    expect(reads("/members/me/profile")).toEqual([{ eventId: EVENT_A }]);
    expect(reads("/members/me/bootstrap")).toEqual([{ eventId: EVENT_A }]);
  });

  it("a year with several events (409): the reload notice", async () => {
    failure = { path: "/members/me/profile", status: 409, code: "EVENT_REQUIRED" };
    expect(((await ProfilePage()) as ReactElement).type).toBe(ScopeReloadNotice);
  });
});

describe("profile travel dates (#2522 review, r4563613377)", () => {
  const BURN_WEEK = { id: "d1", slug: "burn_week", title: "Burn week", date: "2031-08-24", endDate: "2031-08-31" };

  it("annual scope: burn week's phases, as on main", async () => {
    h.importantDates = [BURN_WEEK];
    expect(await editorDates()).toMatchObject({ burnWeekStart: "2031-08-24", burnWeekEnd: "2031-08-31" });
    expect(reads("/events")).toEqual([]);
  });

  it("annual scope without burn week: no dates, the editor's 'not announced' notice, as on main", async () => {
    expect(await editorDates()).toBeNull();
  });

  it("an event with a burn_week row keeps its phases", async () => {
    select("linkedA");
    h.importantDates = [BURN_WEEK];
    expect(await editorDates()).toMatchObject({ burnWeekStart: "2031-08-24" });
  });

  it("an event without burn_week: travel is bounded by the event's own start and end dates", async () => {
    select("linkedA");
    h.events = [{ ...EVENT_SUMMARY, id: EVENT_A, startDate: "2031-07-01", endDate: "2031-07-05" }];
    expect(await editorDates()).toEqual({ rangeStart: "2031-07-01", rangeEnd: "2031-07-05" });
  });

  it("an event with no dates at all: travel stays editable, with no window", async () => {
    select("linkedA");
    h.events = [{ ...EVENT_SUMMARY, id: EVENT_A, startDate: null, endDate: null }];
    expect(await editorDates()).toEqual({});
  });
});

describe("profile editor save", () => {
  const patches = () => sent.filter((r) => r.method === "PATCH").map((r) => [r.query, r.body]);
  const travel = { arrivalDate: "2031-08-25" };

  it("no selection: one PATCH with the active year, as on main", async () => {
    const result = await saveMemberProfile(undefined, undefined, { year: CONFIGURED_YEAR, campYear: travel });
    expect(result).toMatchObject({ success: true });
    expect(patches()).toEqual([[{}, { campYear: travel, year: CONFIGURED_YEAR }]]);
  });

  it("rendered A: travel by A's id; attendance history (annual) through scope=profile", async () => {
    const result = await saveMemberProfile({ eventId: EVENT_A }, 2031, {
      year: 2031,
      campYear: travel,
      yearsAttended: [2030],
    });
    expect(result).toMatchObject({ success: true });
    expect(patches()).toEqual([
      [{}, { campYear: travel, eventId: EVENT_A }],
      [{ scope: "profile" }, { yearsAttended: [2030] }],
    ]);
    expect(reads("/org")).toEqual([]);
    // The rendered year is checked against a fresh read of A's year, not against itself.
    expect(reads("/members/me/bootstrap")).toEqual([{ eventId: EVENT_A }]);
  });

  it("A moved to another year since the page rendered: refused before anything is written (r4563613261)", async () => {
    h.eventYear = 2032;
    const result = await saveMemberProfile({ eventId: EVENT_A }, 2031, { year: 2031, campYear: travel });
    expect(result).toMatchObject({ success: false, error: expect.stringContaining("camp year changed") });
    expect(patches()).toEqual([]);
  });

  it("a pair the page rendered: the PATCH keeps the original selection, year included", async () => {
    const result = await saveMemberProfile({ eventId: EVENT_A, year: 2031 }, 2031, { year: 2031, campYear: travel });
    expect(result).toMatchObject({ success: true });
    expect(patches()).toEqual([[{}, { campYear: travel, eventId: EVENT_A, year: 2031 }]]);
  });

  it("a pair whose label differs from A's camp year: the editor renders the server's year, and that save succeeds (r4563980171)", async () => {
    // A is mapped to camp year 2026 but starts in 2027, and the link carries the 2027 label.
    h.eventYear = 2026;
    const pair = { eventId: EVENT_A, year: 2027 };
    h.selection.mockResolvedValue({ kind: "event", source: "link", ...pair });
    const editor = findElement(await ProfilePage(), SelfProfileForm) as ReactElement<{ year: number }> | null;
    expect(editor?.props.year).toBe(2026);
    const result = await saveMemberProfile(pair, 2026, { year: 2026, campYear: travel });
    expect(result).toMatchObject({ success: true });
    // Render and save resolve the year with the same call: the bootstrap for the full pair.
    expect(reads("/members/me/bootstrap")).toEqual([
      { eventId: EVENT_A, year: "2027" },
      { eventId: EVENT_A, year: "2027" },
    ]);
    expect(patches()).toEqual([[{}, { campYear: travel, eventId: EVENT_A, year: 2027 }]]);
  });

  it("an undated event with a year pair: the guard re-reads with the full pair, and the save succeeds (r4563980212)", async () => {
    h.undatedEvent = true;
    const result = await saveMemberProfile({ eventId: EVENT_A, year: 2031 }, 2031, { year: 2031, campYear: travel });
    expect(result).toMatchObject({ success: true });
    expect(reads("/members/me/bootstrap")).toEqual([{ eventId: EVENT_A, year: "2031" }]);
    expect(patches()).toEqual([[{}, { campYear: travel, eventId: EVENT_A, year: 2031 }]]);
  });

  it("profile-only edits in A read no year: no annual detail is at stake", async () => {
    const result = await saveMemberProfile({ eventId: EVENT_A }, 2031, { year: 2031, profile: { bio: "Hi" } });
    expect(result).toMatchObject({ success: true });
    expect(reads("/members/me/bootstrap")).toEqual([]);
  });

  it("a non-participant's travel save in A: the API's 400 is the message, and nothing else is written", async () => {
    failure = { path: "/members/me/profile", status: 400, code: "VALIDATION_ERROR", eventId: EVENT_A };
    const result = await saveMemberProfile({ eventId: EVENT_A }, 2031, {
      year: 2031,
      campYear: travel,
      yearsAttended: [2030],
    });
    expect(result).toMatchObject({ success: false });
    expect(patches()).toHaveLength(1);
  });
});

describe("summer camp", () => {
  it("no selection: GET /org for the active year, then /summer-camp/events, as on main", async () => {
    await SummerCampPage();
    expect(reads("/org")).toHaveLength(1);
    expect(reads("/summer-camp/events")).toEqual([{}]);
    expect(reads("/members/me/bootstrap")).toEqual([]);
  });

  it("linked event: the year from A's bootstrap (summer-camp rows are chosen by year, not event id)", async () => {
    select("linkedA");
    await SummerCampPage();
    expect(reads("/members/me/bootstrap")).toEqual([{ eventId: EVENT_A }]);
    expect(reads("/org")).toEqual([]);
    expect(reads("/summer-camp/events")).toEqual([{}]);
  });

  it("remembered B refused (400): falls back to the active year, as on main", async () => {
    select("rememberedB");
    failure = { path: "/members/me/bootstrap", status: 400, code: "VALIDATION_ERROR", eventId: EVENT_B };
    await SummerCampPage();
    expect(reads("/org")).toHaveLength(1);
  });
});

describe("member link-outs to the portal (#2522 review, r4563613192)", () => {
  const PORTAL = "https://camp.playaos.app";
  const linkOuts: [string, () => Promise<unknown>, string][] = [
    ["referrals", () => ReferralsPage(), "/member/referrals"],
    [
      "a directory profile",
      () => MemberDetailPage({ params: Promise.resolve({ id: MEMBER_ID }) }),
      `/member/directory/${MEMBER_ID}`,
    ],
    ["playa resources", () => PlayaPage(), "/member/playa"],
  ];

  /** Where a page redirected to: Next.js throws its redirect with the URL in the digest. */
  async function redirectedTo(page: () => Promise<unknown>): Promise<string> {
    try {
      await page();
    } catch (error) {
      const digest = (error as { digest?: string }).digest ?? "";
      if (digest.startsWith("NEXT_REDIRECT")) return digest.split(";")[2] ?? "";
      throw error;
    }
    throw new Error("the page did not redirect");
  }

  it.each(linkOuts)("%s, no selection: the bare portal path, as on main", async (_name, page, path) => {
    expect(await redirectedTo(page)).toBe(`${PORTAL}${path}`);
  });

  it.each(linkOuts)("%s, linked A: the portal path in A", async (_name, page, path) => {
    select("linkedA");
    expect(await redirectedTo(page)).toBe(`${PORTAL}${path}?eventId=${EVENT_A}`);
  });
});
