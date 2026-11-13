import type { ReactNode } from "react";

import { ApiClientError, ApiErrorCode } from "@playaos/api-client";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  selection: { kind: "none" } as Record<string, unknown>,
  redirect: vi.fn(),
  notFound: vi.fn(),
  bootstrap: vi.fn(),
  listPublishedEvents: vi.fn(),
  forget: vi.fn(async (_value: string) => undefined),
  createClient: vi.fn(),
}));

vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => "playaos" }));
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: async () => h.selection }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    h.redirect(url);
    throw new Error("NEXT_REDIRECT");
  },
  notFound: () => {
    h.notFound();
    throw new Error("NEXT_NOT_FOUND");
  },
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosMember: async () => ({
    domains: { memberPortal: { getOnboarding: h.bootstrap, listPublishedEvents: h.listPublishedEvents } },
    member: { id: "member-1" },
  }),
}));
vi.mock("@/lib/playaos/remember-event-selection", () => ({
  forgetEventSelection: h.forget,
  rememberEventSelection: vi.fn(),
}));
// The legacy reads must not run under PlayaOS; these only keep the pages' imports loadable.
vi.mock("@/lib/supabase/server", () => ({ createClient: h.createClient }));
vi.mock("@/lib/storyblok/pay-dues", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storyblok/pay-dues")>()),
  getPayDuesStory: vi.fn(),
  getPayDuesStepStory: vi.fn(),
}));
vi.mock("@/lib/cms", () => ({ getCampInfo: vi.fn() }));
vi.mock("@/lib/payments/member-dues-status", () => ({ getMemberDuesStatus: vi.fn() }));
vi.mock("@/components/payments/givebutter-widget", () => ({ GivebutterWidget: () => null }));
vi.mock("./pay-dues/actions", () => ({ saveDuesTier: vi.fn() }));

const { default: PayDuesPage } = await import("./pay-dues/page");
const { default: PayRvFeesPage } = await import("./pay-rv-fees/page");

const EVENT_A = "11111111-1111-4111-8111-111111111111";
const EVENT_B = "22222222-2222-4222-8222-222222222222";
const PORTAL = "https://wafflecamp.playaos.app";

const PAGES = [
  ["pay-dues", "/member/pay-dues", () => PayDuesPage()],
  ["pay-rv-fees", "/member/pay-rv-fees", () => PayRvFeesPage()],
] as const;

function apiError(status: number, code: string) {
  return new ApiClientError(status, code, code);
}

let replace: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_ORG_SLUG", "wafflecamp");
  h.selection = { kind: "none" };
  h.bootstrap.mockResolvedValue({ year: 2027 });
  h.listPublishedEvents.mockResolvedValue([]);
  replace = vi.fn();
  vi.stubGlobal("location", { ...window.location, replace });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// #2509 review, r4561183856: the redirect is built from the scope the shared loader returns, never
// from the raw selection, so a refused remembered pair cannot open another event in the portal.
describe.each(PAGES)("%s redirect in the shell's scope", (_name, path, page) => {
  it("no selection: the bare portal path, as on main", async () => {
    await expect(page()).rejects.toThrow("NEXT_REDIRECT");
    expect(h.redirect).toHaveBeenCalledWith(`${PORTAL}${path}`);
    expect(h.bootstrap).toHaveBeenCalledWith(undefined);
    expect(h.createClient).not.toHaveBeenCalled();
  });

  it("linked event A the API accepts: the redirect carries A alone", async () => {
    h.selection = { kind: "event", eventId: EVENT_A, source: "link", year: 2031 };
    await expect(page()).rejects.toThrow("NEXT_REDIRECT");
    expect(h.bootstrap).toHaveBeenCalledWith({ eventId: EVENT_A, year: 2031 });
    expect(h.redirect).toHaveBeenCalledWith(`${PORTAL}${path}?eventId=${EVENT_A}`);
  });

  it("remembered B:2031 answered 400: clears the cookie, then opens the bare path, never ?eventId=B", async () => {
    h.selection = { kind: "event", eventId: EVENT_B, source: "cookie", year: 2031 };
    h.bootstrap.mockImplementation(async (scope?: { eventId: string }) => {
      if (scope?.eventId === EVENT_B) throw apiError(400, "VALIDATION_ERROR");
      return { year: 2027 };
    });

    render((await page()) as ReactNode);

    expect(h.redirect).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Opening the payment page");
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`${PORTAL}${path}`));
    expect(h.forget).toHaveBeenCalledWith(`${EVENT_B}:2031`);
    expect(h.forget.mock.invocationCallOrder[0]).toBeLessThan(replace.mock.invocationCallOrder[0] ?? 0);
    expect(h.bootstrap).toHaveBeenLastCalledWith(undefined);
  });

  it("a year with several events (409): the reload notice, no redirect", async () => {
    h.bootstrap.mockRejectedValue(apiError(409, ApiErrorCode.EVENT_REQUIRED));

    render((await page()) as ReactNode);

    expect(h.redirect).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Loading the selected event");
    expect(replace).not.toHaveBeenCalled();
  });

  it("a linked event the API rejects: 404, no redirect", async () => {
    h.selection = { kind: "event", eventId: EVENT_B, source: "link", year: 2031 };
    h.bootstrap.mockRejectedValue(apiError(400, "VALIDATION_ERROR"));

    await expect(page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.redirect).not.toHaveBeenCalled();
  });
});
