import type { ReactNode } from "react";

import { render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * #2509 review, step 3: what each round-5 page actually sends to the PlayaOS API, per row of the
 * parity table. Real pages, real actions, real domains and the real api-client; only `fetch` is
 * stubbed, against a test origin that refuses any other host, so no request leaves the process.
 *
 * Rows: no selection (main's request, or the intended change named in the title), a dated event
 * selected alone, and an undated event selected with its year (the pair).
 */

const API_ORIGIN = "http://playaos.test";
const CLOCK_YEAR = new Date().getFullYear();
const CONFIGURED_YEAR = 2027;
const EVENT_A = "11111111-1111-4111-8111-111111111111";

interface Sent {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
}

const h = vi.hoisted(() => ({
  selection: vi.fn(),
  props: {} as Record<string, Record<string, unknown>>,
  remember: vi.fn(async (_value: string) => undefined),
  participation: null as null | { transportMode: null; attendanceResponse: string; shelterWizardDone: boolean },
  redirect: vi.fn((url: string) => {
    throw Object.assign(new Error(`REDIRECT ${url}`), { url });
  }),
}));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  redirect: h.redirect,
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos", resolveBackend: () => "playaos" }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: h.selection }));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: async () => "member-token" }));
// These server pages render under jsdom here, where `window` exists, so the key's server-only guard
// would throw. Only the guard is bypassed; the key still comes from the stubbed env.
vi.mock("@/lib/playaos/env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/playaos/env")>()),
  getPlayaosApiKey: () => process.env.PLAYAOS_API_KEY ?? "",
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => {
    throw new Error("LEGACY_PATH");
  },
}));
vi.mock("@/lib/playaos/remember-event-selection", () => ({
  rememberEventSelection: h.remember,
  forgetEventSelection: vi.fn(async () => undefined),
}));
vi.mock("@/lib/cache", () => ({ invalidate: new Proxy({}, { get: () => () => undefined }) }));
vi.mock("@/lib/analytics", () => ({
  EVENTS: new Proxy({}, { get: (_target, key) => String(key) }),
  track: () => undefined,
}));

function capture(name: string) {
  return (props: Record<string, unknown>) => {
    h.props[name] = props;
    return null;
  };
}
vi.mock("./checklist/checklist", () => ({ Checklist: capture("Checklist") }));
vi.mock("./packing/packing-list", () => ({ PackingList: capture("PackingList") }));
vi.mock("./shopping/shopping-list", () => ({ ShoppingList: capture("ShoppingList") }));
vi.mock("./documents/document-hub", () => ({ DocumentHub: capture("DocumentHub") }));
vi.mock("@playaos/ui-kit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playaos/ui-kit")>()),
  MemberDuesSummary: capture("MemberDuesSummary"),
  MemberShellLayout: ({ children }: { children?: ReactNode }) => children,
}));
vi.mock("@/components/payments/donation-button", () => ({ DonationButton: () => null }));
vi.mock("@/components/shelters/shelter-card", () => ({ ShelterCard: capture("ShelterCard") }));
vi.mock("@/components/shelters/create-shelter-form", () => ({ CreateShelterForm: capture("CreateShelterForm") }));
vi.mock("@/components/shelters/pending-invite-card", () => ({ PendingInviteCard: () => null }));
// The shell's own chrome is stubbed as in layout.test.tsx: these rows read only its requests and
// whether the selection is remembered.
vi.mock("./onboarding/playaos-onboarding", () => ({
  PlayaosOnboarding: ({ readyContent }: { readyContent: ReactNode }) => readyContent,
}));
vi.mock("@/components/member-nav", () => ({ MemberNav: () => null }));
vi.mock("@/components/notification-toast-listener", () => ({ NotificationToastListener: () => null }));
vi.mock("@/components/user-menu", () => ({ UserMenu: () => null }));
vi.mock("@/components/bike-interest-modal/gate", () => ({ BikeInterestModalGate: () => null }));

import { ShellScopeProvider } from "@/components/member/shell-scope";
import { encodePackingItemId } from "@/lib/playaos/domains/member-packing";
import type { EventSelectionScope } from "@/lib/playaos/event-selection";

const { default: ChecklistPage } = await import("./checklist/page");
const { default: PackingPage } = await import("./packing/page");
const { default: ShoppingPage } = await import("./shopping/page");
const { default: ShelterPage } = await import("./shelter/page");
const { default: DocumentsPage } = await import("./documents/page");
const { default: PaymentsPage } = await import("./payments/page");
const { default: PayDuesPage } = await import("./pay-dues/page");
const { default: MemberLayout } = await import("./layout");

const MEMBER = { id: "member-1", email: "m@example.com", name: "Member", role: "member", burningManBefore: false };
const PAGE = { data: [], nextCursor: null };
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

/** One response per endpoint the round-5 pages call; anything else fails the test. */
function respond(method: string, path: string): unknown {
  const key = `${method} ${path}`;
  if (key === "GET /members/me") return MEMBER;
  if (key === "GET /members/me/bootstrap") {
    return {
      gates: { steps: [], nextGate: null, remainingCount: 0, totalCount: 0 },
      year: CONFIGURED_YEAR,
      eventId: null,
      profile: { ...MEMBER, isDeveloper: false, onboardingPasswordDone: true, profilePhotoPath: "p.jpg" },
      campYear: h.participation,
      confirmedShelterAssignment: null,
      unsignedDocuments: [],
    };
  }
  if (key === "GET /org") return { activeCampYear: CONFIGURED_YEAR, configuredActiveCampYear: CONFIGURED_YEAR };
  if (key === "GET /onboarding/checklist") return PAGE;
  if (key === "GET /onboarding/progress") return PAGE;
  if (key === "GET /onboarding/custom-items") return PAGE;
  if (method === "PUT" && path.startsWith("/onboarding/progress/")) return { id: "p" };
  if (key === "POST /onboarding/custom-items") return { id: "c" };
  if (key === "GET /packing") return { items: [], year: CONFIGURED_YEAR };
  if (key === "PUT /packing/items/status") return { ok: true };
  if (key === "GET /members/me/shelters") return { currentAssignment: null, availableShelters: [], pendingInvites: [] };
  if (key === "GET /members/me/dashboard") return { year: CONFIGURED_YEAR, eventId: null, gateInput: GATE_INPUT };
  if (method === "POST" && path.includes("shelters")) return { id: "shelter-1" };
  if (key === "GET /members/documents/page") {
    return { defaultLegalName: "Member", documents: [], pastYearGroups: [], eventId: null, year: CONFIGURED_YEAR };
  }
  if (key === "GET /members/me/payment-overview") {
    return {
      year: CONFIGURED_YEAR,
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
  }
  throw new Error(`Unexpected PlayaOS request in test: ${key}`);
}

let sent: Sent[] = [];

function stubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
      // Never the production API, nor any host but the test origin.
      if (url.origin !== API_ORIGIN) throw new Error(`Refused request to ${url.origin}`);
      const method = init?.method ?? "GET";
      const path = url.pathname.replace(/^\/api\/v1/, "");
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      sent.push({ method, path, query: Object.fromEntries(url.searchParams), body });
      return new Response(JSON.stringify(respond(method, path)), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
}

/** The requests with this method and path, member lookups aside. */
function requests(method: string, path: string | RegExp): Sent[] {
  return sent.filter((r) => r.method === method && (typeof path === "string" ? r.path === path : path.test(r.path)));
}

function only(method: string, path: string | RegExp): Sent {
  const matched = requests(method, path);
  expect(matched, `${method} ${path}: ${JSON.stringify(sent)}`).toHaveLength(1);
  return matched[0] as Sent;
}

const ROWS = {
  none: { selection: { kind: "none" }, shell: undefined },
  dated: { selection: { kind: "event", eventId: EVENT_A, source: "link" }, shell: { eventId: EVENT_A } },
  pair: {
    selection: { kind: "event", eventId: EVENT_A, source: "link", year: 2031 },
    shell: { eventId: EVENT_A, year: 2031 },
  },
} as const;
type Row = keyof typeof ROWS;

async function renderPage(row: Row, page: () => Promise<ReactNode>) {
  h.selection.mockResolvedValue(ROWS[row].selection);
  const shell: EventSelectionScope | undefined = ROWS[row].shell;
  render(<ShellScopeProvider scope={shell}>{await page()}</ShellScopeProvider>);
}

function action(component: string, key: string, nested?: string): (...args: unknown[]) => Promise<unknown> {
  const actions = h.props[component]?.actions as Record<string, unknown>;
  const holder = (nested ? actions[nested] : actions) as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const run = holder[key] as (...args: unknown[]) => Promise<unknown>;
  // A server action reports failure as a Result instead of throwing; surface it so a refused write
  // fails here with its reason rather than as a missing request.
  return async (...args) => {
    const result = await run(...args);
    if (typeof result === "object" && result !== null && "success" in result && result.success === false) {
      throw new Error(`${component}.${key} failed: ${JSON.stringify(result)}`);
    }
    return result;
  };
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

beforeEach(() => {
  sent = [];
  h.props = {};
  h.participation = null;
  h.remember.mockClear();
  h.redirect.mockClear();
  vi.stubEnv("PLAYAOS_API_BASE_URL", API_ORIGIN);
  vi.stubEnv("PLAYAOS_API_KEY", "test-api-key");
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_ORG_SLUG", "camp");
  stubFetch();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("checklist requests", () => {
  async function readAndWrite(row: Row) {
    await renderPage(row, () => ChecklistPage());
    await action("Checklist", "toggleChecklistItem")("item-1", true);
    await action("Checklist", "addCustomChecklistItem")(form({ name: "Goggles", categoryId: "cat-1" }));
  }

  it("no selection: reads the configured year as on main; tick and add now write the configured year, not the clock year (intended change)", async () => {
    await readAndWrite("none");
    expect(only("GET", "/onboarding/progress").query).toMatchObject({ year: String(CONFIGURED_YEAR) });
    expect(only("GET", "/onboarding/custom-items").query).toMatchObject({ year: String(CONFIGURED_YEAR) });
    expect(only("PUT", "/onboarding/progress/item-1").body).toEqual({ completed: true, year: CONFIGURED_YEAR });
    expect(only("POST", "/onboarding/custom-items").body).toEqual({
      categoryId: "cat-1",
      name: "Goggles",
      year: CONFIGURED_YEAR,
    });
  });

  it("dated event: reads and writes the event alone, no year added", async () => {
    await readAndWrite("dated");
    expect(only("GET", "/onboarding/progress").query).toEqual({ eventId: EVENT_A, limit: expect.any(String) });
    expect(only("PUT", "/onboarding/progress/item-1").body).toEqual({ completed: true, eventId: EVENT_A });
    expect(only("POST", "/onboarding/custom-items").body).toEqual({
      categoryId: "cat-1",
      name: "Goggles",
      eventId: EVENT_A,
    });
  });

  it("undated pair: reads send both; writes send the event alone, as the write body requires", async () => {
    await readAndWrite("pair");
    expect(only("GET", "/onboarding/progress").query).toMatchObject({ eventId: EVENT_A, year: "2031" });
    expect(only("GET", "/onboarding/custom-items").query).toMatchObject({ eventId: EVENT_A, year: "2031" });
    expect(only("PUT", "/onboarding/progress/item-1").body).toEqual({ completed: true, eventId: EVENT_A });
    expect(only("POST", "/onboarding/custom-items").body).toEqual({
      categoryId: "cat-1",
      name: "Goggles",
      eventId: EVENT_A,
    });
  });
});

describe("packing and shopping requests", () => {
  async function packing(row: Row) {
    await renderPage(row, () => PackingPage());
    await action("PackingList", "updateItemStatus")(encodePackingItemId("shelter/rebar-caps"), "have", false);
  }

  it("no selection: reads and writes unscoped, as main does", async () => {
    await packing("none");
    expect(only("GET", "/packing").query).toEqual({});
    expect(only("PUT", "/packing/items/status").body).toEqual({ slug: "shelter/rebar-caps", status: "have" });
  });

  it("dated event: reads and writes the event alone", async () => {
    await packing("dated");
    expect(only("GET", "/packing").query).toEqual({ eventId: EVENT_A });
    expect(only("PUT", "/packing/items/status").body).toEqual({
      slug: "shelter/rebar-caps",
      status: "have",
      eventId: EVENT_A,
    });
  });

  it("undated pair: reads and writes send both", async () => {
    await packing("pair");
    expect(only("GET", "/packing").query).toEqual({ eventId: EVENT_A, year: "2031" });
    expect(only("PUT", "/packing/items/status").body).toEqual({
      slug: "shelter/rebar-caps",
      status: "have",
      eventId: EVENT_A,
      year: 2031,
    });
  });

  it.each([
    ["none", {}],
    ["dated", { eventId: EVENT_A }],
    ["pair", { eventId: EVENT_A, year: "2031" }],
  ] as const)("shopping, %s: reads the packing list exactly as packing does", async (row, query) => {
    await renderPage(row, () => ShoppingPage());
    expect(only("GET", "/packing").query).toEqual(query);
  });
});

describe("shelter requests", () => {
  async function shelter(row: Row) {
    await renderPage(row, () => ShelterPage());
    await action(
      "CreateShelterForm",
      "create",
    )(
      form({
        shelter_type: "tent",
        name: "Dome",
        max_occupants: "2",
        shelter_length_ft: "10",
        shelter_width_ft: "10",
        shelter_height_ft: "6",
      }),
    );
  }

  it("no selection: the page and create keep main's clock year; the gate keeps main's unscoped dashboard", async () => {
    await shelter("none");
    expect(only("GET", "/members/me/shelters").query).toEqual({ year: String(CLOCK_YEAR) });
    expect(only("GET", "/members/me/dashboard").query).toEqual({});
    expect(only("POST", /shelters/).body).toMatchObject({ year: CLOCK_YEAR });
    expect(only("POST", /shelters/).body).not.toHaveProperty("eventId");
  });

  it("dated event: page, gate and create send the event alone, never the clock year", async () => {
    await shelter("dated");
    expect(only("GET", "/members/me/shelters").query).toEqual({ eventId: EVENT_A });
    expect(only("GET", "/members/me/dashboard").query).toEqual({ eventId: EVENT_A });
    expect(only("POST", /shelters/).body).toMatchObject({ eventId: EVENT_A });
    expect(only("POST", /shelters/).body).not.toHaveProperty("year");
  });

  it("undated pair: page, gate and create send both", async () => {
    await shelter("pair");
    expect(only("GET", "/members/me/shelters").query).toEqual({ eventId: EVENT_A, year: "2031" });
    expect(only("GET", "/members/me/dashboard").query).toEqual({ eventId: EVENT_A, year: "2031" });
    expect(only("POST", /shelters/).body).toMatchObject({ eventId: EVENT_A, year: 2031 });
  });
});

describe("documents and payments reads", () => {
  it.each([
    ["none (unscoped, as main)", "none", {}],
    ["dated event alone", "dated", { eventId: EVENT_A }],
    ["undated pair, both", "pair", { eventId: EVENT_A, year: "2031" }],
  ] as const)("documents, %s", async (_title, row, query) => {
    await renderPage(row, () => DocumentsPage());
    expect(only("GET", "/members/documents/page").query).toEqual(query);
  });

  it.each([
    ["none (unscoped, as main)", "none", {}],
    ["dated event alone", "dated", { eventId: EVENT_A }],
    ["undated pair, both", "pair", { eventId: EVENT_A, year: "2031" }],
  ] as const)("payments, %s", async (_title, row, query) => {
    await renderPage(row, () => PaymentsPage());
    expect(only("GET", "/members/me/payment-overview").query).toEqual(query);
  });
});

describe("pay-dues redirect", () => {
  it.each([
    ["none: the bare portal path, as main", "none", "https://camp.playaos.app/member/pay-dues"],
    ["dated event: the event alone", "dated", `https://camp.playaos.app/member/pay-dues?eventId=${EVENT_A}`],
    [
      "undated pair: the event alone, since the portal reads no year for a selection",
      "pair",
      `https://camp.playaos.app/member/pay-dues?eventId=${EVENT_A}`,
    ],
  ] as const)("%s", async (_title, row, url) => {
    h.selection.mockResolvedValue(ROWS[row].selection);
    await expect(PayDuesPage()).rejects.toMatchObject({ url });
    // r4561183856: the link comes from the scope the shell's own bootstrap read accepted.
    const shell = ROWS[row].shell;
    expect(only("GET", "/members/me/bootstrap").query).toEqual(
      shell ? { eventId: shell.eventId, ...("year" in shell ? { year: String(shell.year) } : {}) } : {},
    );
  });
});

// Trace C (#2509 review): the bootstrap answers 200 for an event the member is not in, with
// `campYear` null. The link shows that event for the visit; only a participant's link is remembered.
describe("a linked event the member is not in", () => {
  async function shell(row: Row) {
    h.selection.mockResolvedValue(ROWS[row].selection);
    render(await MemberLayout({ children: <p>page</p> }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  it("non-participant: the shell reads the event, nothing is remembered, and the next bare visit sends no eventId", async () => {
    h.participation = null;
    await shell("pair");
    expect(only("GET", "/members/me/bootstrap").query).toEqual({ eventId: EVENT_A, year: "2031" });
    expect(h.remember).not.toHaveBeenCalled();

    sent = [];
    await shell("none");
    expect(only("GET", "/members/me/bootstrap").query).toEqual({});
  });

  it("participant: the same link is remembered", async () => {
    h.participation = { transportMode: null, attendanceResponse: "attending", shelterWizardDone: true };
    await shell("pair");
    expect(h.remember).toHaveBeenCalledWith(`${EVENT_A}:2031`);
  });
});
