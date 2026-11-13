// @vitest-environment node
import { NextRequest } from "next/server";

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ADR-103 D6 link-out / hide dispositions (PLA-1388), exercised end to end on
 * each page, server action and route handler. Every legacy entry point throws
 * `LEGACY_PATH`, so a playaos case passes only when it never reaches legacy, and
 * a legacy case passes only when it goes on to the legacy code unchanged.
 */

const organizer = vi.hoisted(() => ({ getList: vi.fn(), deleteBin: vi.fn(), member: vi.fn() }));
const backendFlag = vi.hoisted(() => ({ backend: "legacy" as "legacy" | "playaos" }));
vi.mock("@/lib/playaos/flag", () => ({
  globalBackend: () => backendFlag.backend,
  resolveBackend: () => backendFlag.backend,
}));

const legacy = vi.hoisted(() => () => {
  throw new Error("LEGACY_PATH");
});
vi.mock("@/lib/supabase/server", () => ({ createClient: legacy, createServiceClient: legacy }));
vi.mock("@/lib/supabase/client", () => ({ createClient: legacy }));
// Refusal gates must run before any facade/client work; keep those calls observable
// without loading every legacy domain during the gate's dynamic import.
vi.mock("@/lib/playaos", () => ({ getPlayaos: legacy, getCurrentMember: legacy }));
vi.mock("@/lib/playaos/current-member", () => ({ getCurrentMember: legacy }));
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: legacy,
  requirePlayaosMember: organizer.member,
  getPlayaosBearerMember: legacy,
}));
vi.mock("@/lib/playaos/token", () => ({ getMemberToken: legacy }));
vi.mock("@/lib/errors/helpers", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/errors/helpers")>()),
  requireAuth: async () => legacy(),
}));
vi.mock("@/lib/api/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/auth")>()),
  getAuthenticatedUser: async () => legacy(),
}));
vi.mock("@/lib/errors/logger", () => ({ logError: vi.fn(), logWarning: vi.fn(), logInfo: vi.fn(), logDebug: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

// Keep redirect tests from loading heavy legacy client UI that cannot render after redirect.
vi.mock("@/components/page-header", () => ({ PageHeader: () => null }));
vi.mock("@/app/(portal)/admin/contacts/contacts-table", () => ({ ContactsTable: () => null }));
vi.mock("@/app/(portal)/admin/email/actions", () => ({
  setupContactSync: legacy,
  triggerContactSync: legacy,
}));
vi.mock("@/app/(portal)/admin/calendar/calendar-event-list", () => ({ CalendarEventList: () => null }));
vi.mock("@/app/(portal)/admin/calendar/create-event-form", () => ({ CreateEventForm: () => null }));
vi.mock("@/app/(portal)/admin/calendar/sync-panel", () => ({ SyncPanel: () => null }));
vi.mock("@/app/(portal)/admin/settings/integrations/camp-calendar-panel", () => ({ CampCalendarPanel: () => null }));
vi.mock("@/app/(portal)/admin/settings/integrations/google-services-panel", () => ({
  GoogleServicesPanel: () => null,
}));
vi.mock("@/app/(portal)/admin/settings/integrations/resend-contact-sync-panel", () => ({
  ResendContactSyncPanel: () => null,
}));

vi.mock("@/lib/cache", () => ({ invalidate: { memberPackOrganizer: vi.fn() } }));
// No event selection: the organizer pages read the active year, as before (playa-0i3qp.11.140).
vi.mock("@/lib/playaos/event-selection-server", () => ({ getEventSelection: async () => ({ kind: "none" }) }));
vi.mock("@/app/(portal)/member/pack-organizer/pack-organizer-list", () => ({ PackOrganizerList: () => null }));
vi.mock("@/app/(portal)/member/pack-organizer/[id]/bin-detail", () => ({ BinDetail: () => null }));

const props = {
  params: Promise.resolve({ id: "00000000-0000-0000-0000-000000000000" }),
  searchParams: Promise.resolve({}),
};

type PageModule = { default: (pageProps: typeof props) => unknown };
type ActionResult = { success: boolean; error?: string };
type Handler = (request: NextRequest, context: typeof props) => Promise<Response>;

const PORTAL = "https://wafflecamp.playaos.app";

const LINK_OUT_PAGES: [string, () => Promise<PageModule>, string][] = [
  ["/admin/calendar", () => import("@/app/(portal)/admin/calendar/page"), "/admin/calendar"],
  ["/admin/contacts", () => import("@/app/(portal)/admin/contacts/page"), "/admin/contacts"],
  ["/admin/contacts-sync", () => import("@/app/(portal)/admin/contacts-sync/page"), "/admin/contacts-sync"],
  [
    "/admin/settings/integrations",
    () => import("@/app/(portal)/admin/settings/integrations/page"),
    "/admin/settings/integrations",
  ],
  ["/member/account", () => import("@/app/(portal)/member/account/page"), "/member/settings/account"],
  ["/account/delete", () => import("@/app/(public)/account/delete/page"), "/member/settings/account"],
  ["/delete-account", () => import("@/app/(public)/delete-account/page"), "/member/settings/account"],
];

const HIDDEN_PAGES: [string, () => Promise<PageModule>][] = [
  ["/member/rideshare", () => import("@/app/(portal)/member/rideshare/page")],
  ["/oauth/consent", () => import("@/app/oauth/consent/page")],
  ["/auth/not-registered", () => import("@/app/(auth)/auth/not-registered/page")],
];

const REFUSED_ACTIONS: [string, () => Promise<ActionResult>][] = [
  ["calendar getCalendars", async () => (await import("@/app/(portal)/admin/calendar/actions")).getCalendars()],
  ["contacts syncAllContacts", async () => (await import("@/app/(portal)/admin/contacts/actions")).syncAllContacts()],
  [
    "contacts-sync preview",
    async () => (await import("@/app/(portal)/admin/contacts-sync/actions")).getContactsSyncPreview(),
  ],
  [
    "camp calendar writable list",
    async () =>
      (await import("@/app/(portal)/admin/settings/integrations/camp-calendar-actions")).getWritableCalendars(),
  ],
  [
    "rideshare cancelRideOffer",
    async () => (await import("@/app/(portal)/member/rideshare/actions")).cancelRideOffer("offer-1"),
  ],
  [
    "account changeEmail",
    async () => (await import("@/app/(portal)/member/account/actions")).changeEmail("a@example.com"),
  ],
  [
    "documents browseGoogleDrive",
    async () => (await import("@/app/(portal)/admin/documents/actions")).browseGoogleDrive(),
  ],
];

const HIDDEN_ROUTES: [string, () => Promise<Handler>][] = [
  ["GET /api/member/rideshare", async () => (await import("@/app/api/member/rideshare/route")).GET],
  ["POST /api/member/rideshare/join", async () => (await import("@/app/api/member/rideshare/join/route")).POST],
  ["POST /api/member/rideshare/offer", async () => (await import("@/app/api/member/rideshare/offer/route")).POST],
  [
    "DELETE /api/member/rideshare/offer/[id]",
    async () => (await import("@/app/api/member/rideshare/offer/[id]/route")).DELETE,
  ],
  ["POST /api/member/rideshare/request", async () => (await import("@/app/api/member/rideshare/request/route")).POST],
  [
    "DELETE /api/member/rideshare/request/[id]",
    async () => (await import("@/app/api/member/rideshare/request/[id]/route")).DELETE,
  ],
  ["GET /api/member/gates", async () => (await import("@/app/api/member/gates/route")).GET],
  ["GET /api/admin/contacts", async () => (await import("@/app/api/admin/contacts/route")).GET],
  ["GET /api/auth/google/callback", async () => (await import("@/app/api/auth/google/callback/route")).GET],
  ["POST /api/auth/google/disconnect", async () => (await import("@/app/api/auth/google/disconnect/route")).POST],
  ["GET /api/mcp", async () => (await import("@/app/api/mcp/route")).GET],
  ["POST /api/mcp", async () => (await import("@/app/api/mcp/route")).POST],
  [
    "GET /.well-known/oauth-protected-resource",
    async () => (await import("@/app/.well-known/oauth-protected-resource/route")).GET,
  ],
];

// Compilation belongs to setup, not an individual refusal assertion's timeout.
beforeAll(async () => {
  await Promise.all([
    ...LINK_OUT_PAGES.map(([, load]) => load()),
    ...HIDDEN_PAGES.map(([, load]) => load()),
    ...HIDDEN_ROUTES.map(([, load]) => load()),
    import("@/app/(portal)/admin/documents/actions"),
  ]);
}, 30_000);

async function render(load: () => Promise<PageModule>): Promise<unknown> {
  const page = await load();
  return page.default(props);
}

beforeEach(() => {
  organizer.member.mockReset().mockImplementation(legacy);
  organizer.getList.mockReset();
  organizer.deleteBin.mockReset();
  vi.stubEnv("NEXT_PUBLIC_PLAYAOS_ORG_SLUG", "wafflecamp");
});

afterEach(() => {
  backendFlag.backend = "legacy";
  vi.unstubAllEnvs();
});

describe("under PLAYAOS_BACKEND=playaos", () => {
  beforeEach(() => {
    backendFlag.backend = "playaos";
  });

  it("the organizer renders account bins and deletes through the verified member facade", async () => {
    const id = "00000000-0000-0000-0000-000000000000";
    organizer.member.mockResolvedValue({ domains: { packingOrganizer: organizer } });
    organizer.getList.mockResolvedValue({ year: 2026, bins: [{ id, name: "Empty account bin" }], items: [] });
    organizer.deleteBin.mockResolvedValue(undefined);
    await expect(render(() => import("@/app/(portal)/member/pack-organizer/page"))).resolves.toBeTruthy();
    await expect(render(() => import("@/app/(portal)/member/pack-organizer/[id]/page"))).resolves.toBeTruthy();
    const { deleteBin } = await import("@/app/(portal)/member/pack-organizer/actions");
    await expect(deleteBin(2026, id)).resolves.toHaveProperty("success", true);
    expect(organizer.getList).toHaveBeenCalledTimes(2);
    expect(organizer.deleteBin).toHaveBeenCalledWith(id, 2026);
    expect(organizer.member).toHaveBeenCalledTimes(3);
  });

  it.each(LINK_OUT_PAGES)("%s links out to the PlayaOS portal", async (_route, load, portalPath) => {
    await expect(render(load)).rejects.toThrow(`REDIRECT:${PORTAL}${portalPath}`);
  });

  it.each(HIDDEN_PAGES)("%s is not found", async (_route, load) => {
    await expect(render(load)).rejects.toThrow("NOT_FOUND");
  });

  it.each(REFUSED_ACTIONS)("%s refuses without touching legacy", async (_name, call) => {
    const result = await call();
    expect(result.success).toBe(false);
    expect(result.error).not.toContain("LEGACY_PATH");
  });

  it.each(HIDDEN_ROUTES)("%s returns 404", async (_name, load) => {
    const handler = await load();
    const response = await handler(new NextRequest("http://localhost/x", { method: "POST" }), props);
    expect(response.status).toBe(404);
  });

  it("the OAuth consent action refuses", async () => {
    const { handleOAuthDecision } = await import("@/app/oauth/consent/actions");
    const form = new FormData();
    form.set("decision", "approve");
    form.set("authorization_id", "auth-1");
    await expect(handleOAuthDecision(form)).rejects.toThrow(/PLAYAOS_BACKEND=playaos/);
  });

  it("the MCP auth factories refuse", async () => {
    const auth = await import("@/lib/mcp/auth");
    expect(() => auth.createAnonSupabaseClient()).toThrow(/PLAYAOS_BACKEND=playaos/);
    expect(() => auth.createServiceSupabaseClient()).toThrow(/PLAYAOS_BACKEND=playaos/);
    expect(() => auth.createUserSupabaseClient("token")).toThrow(/PLAYAOS_BACKEND=playaos/);
  });

  it("phone verification is unavailable", async () => {
    vi.stubEnv("NEXT_PUBLIC_PHONE_VERIFICATION_ENABLED", "true");
    const { requestPhoneVerification, verifyPhoneOTP } = await import("@/components/member/phone-actions");
    await expect(requestPhoneVerification("u1", "5555555555")).resolves.toHaveProperty("error");
    await expect(verifyPhoneOTP("u1", "123456")).resolves.toHaveProperty("error");
  });
});

describe("under PLAYAOS_BACKEND=legacy (unchanged)", () => {
  it.each(
    LINK_OUT_PAGES.filter(([route]) => route !== "/delete-account"),
  )("%s goes on to the legacy code", async (_route, load) => {
    await expect(render(load)).rejects.toThrow("LEGACY_PATH");
  });

  it("/delete-account renders the request form", async () => {
    await expect(render(() => import("@/app/(public)/delete-account/page"))).resolves.toBeTruthy();
  });

  it.each(HIDDEN_PAGES)("%s still renders (no 404)", async (_route, load) => {
    const outcome = await render(load).then(
      () => "rendered",
      (error: Error) => error.message,
    );
    expect(outcome).not.toBe("NOT_FOUND");
  });

  it.each(REFUSED_ACTIONS)("%s goes on to the legacy code", async (_name, call) => {
    const result = await call();
    expect(result.success).toBe(false);
    expect(result.error).toContain("LEGACY_PATH");
  });

  it("phone verification still reaches the legacy store", async () => {
    vi.stubEnv("NEXT_PUBLIC_PHONE_VERIFICATION_ENABLED", "true");
    const { requestPhoneVerification } = await import("@/components/member/phone-actions");
    await expect(requestPhoneVerification("u1", "5555555555")).rejects.toThrow("LEGACY_PATH");
  });
});
