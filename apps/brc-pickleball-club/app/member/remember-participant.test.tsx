// @vitest-environment jsdom
import { createClient, type MemberBootstrap } from "@playaos/api-client";
import { cleanup, render, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Request-level: the real pages, loaders and @playaos/api-client run; only `fetch` is stubbed, so
// each case asserts the request the page sent and whether it remembered the link (as #2509 did).
const h = vi.hoisted(() => ({
  session: vi.fn(),
  selection: vi.fn(),
  remember: vi.fn<(value: string) => Promise<void>>(async () => undefined),
  campYear: null as MemberBootstrap["campYear"],
}));

vi.mock("@/lib/playaos/session", () => ({ getMemberSession: h.session }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: h.selection }));
vi.mock("@/lib/playaos/remember-event-selection", () => ({ rememberEventSelection: h.remember }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
  notFound: () => {
    throw new Error("not-found");
  },
}));
// The page chrome is not under test; the remember decision and the requests are.
vi.mock("@playaos/ui-kit", () => ({
  MemberDashboard: () => <p>dashboard</p>,
  MemberDuesSummary: () => null,
}));
vi.mock("./onboarding/_components/MemberPreparation", () => ({ MemberPreparation: () => <p>preparation</p> }));

const { default: MemberHomePage } = await import("./page");
const { default: MemberOnboardingPage } = await import("./onboarding/page");

const PROFILE_ID = "11111111-1111-4111-8111-111111111111";
const EVENT_A = "55555555-5555-4555-8555-555555555555";
const BASE_URL = "https://api.test";

interface Sent {
  path: string;
  query: Record<string, string>;
}
let sent: Sent[] = [];

function bootstrap(): MemberBootstrap {
  return {
    year: 2031,
    eventId: EVENT_A,
    profile: { id: PROFILE_ID } as MemberBootstrap["profile"],
    campYear: h.campYear,
    confirmedShelterAssignment: null,
    unsignedDocuments: [],
    gates: { year: 2031, eventId: EVENT_A, nextGate: null, remainingCount: 0, totalCount: 0, steps: [] },
  };
}

/** One response per endpoint the two pages read; anything else answers 404 (dues stay unavailable). */
function respond(path: string): unknown {
  if (path.endsWith("/members/me/bootstrap")) return bootstrap();
  if (path.endsWith("/members/me/dashboard")) return { year: 2031, profile: { id: PROFILE_ID } };
  if (path.endsWith("/org")) return { id: "camp", configuredActiveCampYear: 2027 };
  return undefined;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  sent = [];
  h.campYear = null;
  h.remember.mockClear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      sent.push({ path: url.pathname, query: Object.fromEntries(url.searchParams) });
      const body = respond(url.pathname);
      return body === undefined ? json(404, { error: { code: "NOT_FOUND", message: "not found" } }) : json(200, body);
    }),
  );
  h.session.mockResolvedValue({
    claims: { orgId: "camp", profileId: PROFILE_ID },
    client: createClient({ apiKey: "pk_test_key", baseUrl: BASE_URL }).withMember("member-token"),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function bootstrapQuery(): Record<string, string> {
  const matched = sent.filter((request) => request.path.endsWith("/members/me/bootstrap"));
  expect(matched, JSON.stringify(sent)).toHaveLength(1);
  return (matched[0] as Sent).query;
}

const PAGES = [
  ["member home", () => MemberHomePage()],
  ["camp preparation", () => MemberOnboardingPage()],
] as const;

// A linked event the member is not in: the bootstrap answers 200 with `campYear` null. The link shows
// that event for this visit; only a participant's link is remembered, so a non-participant's bare
// visits stay on the default scope.
describe.each(PAGES)("%s remembers a linked event only for a participant", (_name, page) => {
  it("participant: reads the link's event and remembers it", async () => {
    h.selection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link", year: 2031 });
    h.campYear = { attendanceResponse: "attending", transportMode: null, shelterWizardDone: false };

    render((await page()) as ReactNode);

    expect(bootstrapQuery()).toEqual({ eventId: EVENT_A, year: "2031" });
    await waitFor(() => expect(h.remember).toHaveBeenCalledWith(`${EVENT_A}:2031`));
  });

  it("non-participant: reads the link's event and does not remember it", async () => {
    h.selection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "link", year: 2031 });

    render((await page()) as ReactNode);

    expect(bootstrapQuery()).toEqual({ eventId: EVENT_A, year: "2031" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(h.remember).not.toHaveBeenCalled();
  });

  it("remembered participant event: reads it and writes no cookie", async () => {
    h.selection.mockResolvedValue({ kind: "event", eventId: EVENT_A, source: "cookie", year: 2031 });
    h.campYear = { attendanceResponse: "attending", transportMode: null, shelterWizardDone: false };

    render((await page()) as ReactNode);

    expect(bootstrapQuery()).toEqual({ eventId: EVENT_A, year: "2031" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(h.remember).not.toHaveBeenCalled();
  });
});
