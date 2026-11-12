import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  key: vi.fn(),
  rate: vi.fn(),
  recipients: vi.fn(),
  composer: vi.fn(),
  broadcast: vi.fn(),
  history: vi.fn(),
  delivery: vi.fn(),
  retry: vi.fn(),
  retryAll: vi.fn(),
  dismiss: vi.fn(),
  setup: vi.fn(),
  sync: vi.fn(),
  super: vi.fn(),
  preview: vi.fn(),
  contactSync: vi.fn(),
  release: vi.fn(),
  resolveEventScope: vi.fn(),
  activeYear: vi.fn(),
}));
vi.mock("@playa-os/db", async () => ({
  ...(await vi.importActual<typeof import("@playa-os/db")>("@playa-os/db")),
  validateApiKey: mocks.key,
  checkRateLimit: mocks.rate,
  isAccountDeletionPending: vi.fn().mockResolvedValue(false),
  getMemberProfileForSupabaseUser: (await import("./member-token-helpers")).getMemberProfileForSupabaseUserMock,
}));
vi.mock("@playa-os/auth", async () => ({
  verifySupabaseJwt: (await import("./member-token-helpers")).verifySupabaseJwtMock,
}));
vi.mock("@playa-os/portal-data/org/event-scope", () => ({
  resolveEventScope: mocks.resolveEventScope,
  MIN_EVENT_SCOPE_YEAR: 2000,
  MAX_EVENT_SCOPE_YEAR: 2100,
  // No legacy camp-year mapping: an event's camp year is its start year (playa-0i3qp.11.107).
  getEventCampYear: async (_orgId: string, event: { startDate: string | null }) =>
    event.startDate ? Number(event.startDate.slice(0, 4)) : null,
}));
vi.mock("@playa-os/portal-data/settings/camp-year-lifecycle-reads", () => ({ getActiveYear: mocks.activeYear }));
vi.mock("@playa-os/portal-data/email/admin-recipients", async () => ({
  filterNeedsAudienceScope: (
    await vi.importActual<typeof import("@playa-os/portal-data/email/admin-recipients")>(
      "@playa-os/portal-data/email/admin-recipients",
    )
  ).filterNeedsAudienceScope,
  getEmailRecipients: mocks.recipients,
  getEmailComposerOptions: mocks.composer,
}));
vi.mock("@playa-os/portal-data/email/admin-marketing", () => ({
  sendCampBroadcast: mocks.broadcast,
  campEmailHistory: mocks.history,
  setupEmailContacts: mocks.setup,
  syncCampEmailTemplates: mocks.sync,
  syncEmailContacts: mocks.contactSync,
  hasCampEmailSuperCapability: mocks.super,
}));
vi.mock("@playa-os/portal-data/applications/delivery-receipt", () => ({
  releaseStuckInvitationDeliveries: mocks.release,
}));
vi.mock("@playa-os/portal-data/email/admin-delivery", () => ({
  EmailAdminError: class extends Error {},
  emailDeliveryPage: mocks.delivery,
  retryDeliveryLog: mocks.retry,
  retryFailedDeliveries: mocks.retryAll,
  dismissDeliveryLog: mocks.dismiss,
}));
vi.mock("@playa-os/portal-data/email/templates-admin", () => ({ renderCampEmailCmsPreview: mocks.preview }));
const { emailsAdminRouter } = await import("../emails-admin");
const { errorHandler } = await import("../../../middleware/error-handler");
const { asAdmin, asMember, asInactiveAdmin, MEMBER_HEADER, SELF_PROFILE_ID } = await import("./member-token-helpers");
emailsAdminRouter.onError(errorHandler);
const ORG = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";
const headers = { Authorization: "Bearer pk_test", "Content-Type": "application/json", ...MEMBER_HEADER };
beforeEach(() => {
  vi.resetAllMocks();
  asAdmin();
  mocks.rate.mockResolvedValue({ allowed: true, count: 1, limit: 100, retryAfter: null });
  mocks.key.mockResolvedValue({ orgId: ORG, keyId: "k", scopes: ["emails:read", "emails:write"], plan: "free" });
  mocks.super.mockResolvedValue(false);
  mocks.activeYear.mockResolvedValue({ year: 2026 });
  mocks.resolveEventScope.mockImplementation(async ({ year }: { year?: number }) => ({ status: "annual", year }));
});
describe("admin communications API", () => {
  it("requires a live member admin for recipient data", async () => {
    asMember();
    const r = await emailsAdminRouter.request("/email/recipients", { method: "POST", headers, body: "{}" });
    expect(r.status).toBe(403);
    expect(mocks.recipients).not.toHaveBeenCalled();
  });
  it("rejects inactive admins before broadcasts", async () => {
    asInactiveAdmin();
    const r = await emailsAdminRouter.request("/email/broadcasts", {
      method: "POST",
      headers,
      body: JSON.stringify({ subject: "Hi", body: "Content" }),
    });
    expect(r.status).toBe(403);
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });
  it("forwards validated filters with key camp isolation", async () => {
    mocks.recipients.mockResolvedValue([]);
    const filter = { isAttending: false, isBuildWeek: true, paymentStatus: ["unpaid"] };
    const r = await emailsAdminRouter.request("/email/recipients", {
      method: "POST",
      headers,
      body: JSON.stringify(filter),
    });
    expect(r.status).toBe(200);
    expect(mocks.recipients).toHaveBeenCalledWith(ORG, filter, undefined, { year: 2026 });
  });
  it("binds broadcast sender to authenticated actor and refuses conflicting audiences", async () => {
    mocks.broadcast.mockResolvedValue({ success: true, sent: 1, failed: 0, total: 1 });
    const r = await emailsAdminRouter.request("/email/broadcasts", {
      method: "POST",
      headers,
      body: JSON.stringify({ subject: "Hi", body: "Content" }),
    });
    expect(r.status).toBe(200);
    expect(mocks.broadcast).toHaveBeenCalledWith(
      ORG,
      SELF_PROFILE_ID,
      { subject: "Hi", body: "Content" },
      { year: 2026 },
    );
    const bad = await emailsAdminRouter.request("/email/broadcasts", {
      method: "POST",
      headers,
      body: JSON.stringify({ subject: "Hi", body: "Content", filter: {}, segmentKey: "admins" }),
    });
    expect(bad.status).toBe(400);
  });
  it("scopes retries and dismissals to authenticated camp", async () => {
    mocks.retry.mockResolvedValue({ success: true });
    mocks.dismiss.mockResolvedValue({ success: true });
    for (const action of ["retry", "dismiss"]) {
      expect(
        (await emailsAdminRouter.request(`/email/delivery/${ID}/${action}`, { method: "POST", headers })).status,
      ).toBe(200);
    }
    expect(mocks.retry).toHaveBeenCalledWith(ORG, ID);
    expect(mocks.dismiss).toHaveBeenCalledWith(ORG, ID);
  });
  it("syncs contacts into the authenticated camp's Resend account for super admins only", async () => {
    const denied = await emailsAdminRouter.request("/email/contacts/sync", { method: "POST", headers });
    expect(denied.status).toBe(403);
    expect(mocks.contactSync).not.toHaveBeenCalled();
    mocks.super.mockResolvedValue(true);
    mocks.contactSync.mockResolvedValue({
      synced: 3,
      failed: 0,
      skipped: false,
      cursor: null,
      message: "Synced 3 contacts.",
    });
    const r = await emailsAdminRouter.request("/email/contacts/sync", { method: "POST", headers });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ synced: 3, skipped: false, cursor: null });
    expect(mocks.contactSync).toHaveBeenCalledWith(ORG, { year: 2026 }, { cursor: null });
  });
  it("passes a resume cursor through to the contact sync", async () => {
    mocks.super.mockResolvedValue(true);
    mocks.contactSync.mockResolvedValue({ synced: 2, failed: 0, skipped: true, cursor: "next", message: "partial" });
    const r = await emailsAdminRouter.request("/email/contacts/sync?cursor=abc", { method: "POST", headers });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ skipped: true, cursor: "next" });
    expect(mocks.contactSync).toHaveBeenCalledWith(ORG, { year: 2026 }, { cursor: "abc" });
  });
  it("releases a stuck invitation delivery scoped to the authenticated camp", async () => {
    mocks.release.mockResolvedValue(1);
    const r = await emailsAdminRouter.request(`/email/delivery/applications/${ID}/release`, {
      method: "POST",
      headers,
    });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ released: 1 });
    expect(mocks.release).toHaveBeenCalledWith(ORG, ID);
  });
  it("refuses invitation release to non-admin members", async () => {
    asMember();
    const r = await emailsAdminRouter.request(`/email/delivery/applications/${ID}/release`, {
      method: "POST",
      headers,
    });
    expect(r.status).toBe(403);
    expect(mocks.release).not.toHaveBeenCalled();
  });
  it("requires org-local elevated capability for provider configuration", async () => {
    const r = await emailsAdminRouter.request("/email/contacts/setup", { method: "POST", headers });
    expect(r.status).toBe(403);
    expect(mocks.super).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID);
    expect(mocks.setup).not.toHaveBeenCalled();
  });
});

describe("admin communications with an event scope (ADR-132)", () => {
  const EVENT = "66666666-6666-4666-8666-666666666666";
  const event = { id: EVENT, name: "Regional", slug: "regional", startDate: "2027-03-01", endDate: null };
  const post = (path: string, payload: unknown) =>
    emailsAdminRouter.request(path, { method: "POST", headers, body: JSON.stringify(payload) });

  it("targets an explicit event's participants with the event's year", async () => {
    mocks.resolveEventScope.mockResolvedValueOnce({ status: "event", event });
    mocks.recipients.mockResolvedValue([]);
    const r = await post("/email/recipients", { paymentStatus: ["unpaid"], eventId: EVENT });
    expect(r.status).toBe(200);
    expect(mocks.resolveEventScope).toHaveBeenCalledWith({ orgId: ORG, year: undefined, eventId: EVENT });
    expect(mocks.recipients).toHaveBeenCalledWith(ORG, { paymentStatus: ["unpaid"] }, undefined, {
      year: 2027,
      eventId: EVENT,
    });
  });

  it("keeps an unambiguous year-only audience on the annual path", async () => {
    mocks.recipients.mockResolvedValue([]);
    await post("/email/recipients", { isAttending: true, year: 2025 });
    expect(mocks.recipients).toHaveBeenCalledWith(ORG, { isAttending: true }, undefined, { year: 2025 });
  });

  it("does not resolve a scope for a plain member-id audience", async () => {
    mocks.recipients.mockResolvedValue([]);
    await post("/email/recipients", { memberIds: [ID] });
    expect(mocks.resolveEventScope).not.toHaveBeenCalled();
    expect(mocks.recipients).toHaveBeenCalledWith(ORG, { memberIds: [ID] }, undefined, null);
  });

  it("bounds an explicit event's role-only audience to the event, but keeps a year-only one camp-wide", async () => {
    mocks.resolveEventScope.mockResolvedValueOnce({ status: "event", event });
    mocks.recipients.mockResolvedValue([]);
    await post("/email/recipients", { roles: ["admin"], eventId: EVENT });
    expect(mocks.recipients).toHaveBeenCalledWith(ORG, { roles: ["admin"] }, undefined, { year: 2027, eventId: EVENT });
    mocks.resolveEventScope.mockClear();
    // Matches a send: a year-only filter that depends on no year never selects an event.
    await post("/email/recipients", { roles: ["admin"], year: 2027 });
    expect(mocks.resolveEventScope).not.toHaveBeenCalled();
    expect(mocks.recipients).toHaveBeenLastCalledWith(ORG, { roles: ["admin"] }, undefined, null);
  });

  it("sets up and syncs an explicit event's contacts with the event's year", async () => {
    mocks.super.mockResolvedValue(true);
    mocks.resolveEventScope.mockResolvedValue({ status: "event", event });
    mocks.setup.mockResolvedValue({ segmentIds: {}, failedSegments: [], scope: `event:${EVENT}` });
    mocks.contactSync.mockResolvedValue({ synced: 1, failed: 0, skipped: false, cursor: null, message: "ok" });
    const setup = await emailsAdminRouter.request(`/email/contacts/setup?eventId=${EVENT}`, {
      method: "POST",
      headers,
    });
    expect(setup.status).toBe(200);
    expect(await setup.json()).toMatchObject({ scope: `event:${EVENT}` });
    expect(mocks.setup).toHaveBeenCalledWith(ORG, { year: 2027, eventId: EVENT });
    const sync = await emailsAdminRouter.request(`/email/contacts/sync?eventId=${EVENT}&cursor=abc`, {
      method: "POST",
      headers,
    });
    expect(sync.status).toBe(200);
    expect(mocks.contactSync).toHaveBeenCalledWith(ORG, { year: 2027, eventId: EVENT }, { cursor: "abc" });
  });

  it("returns 409 EVENT_REQUIRED for contact setup and sync in an ambiguous year", async () => {
    mocks.super.mockResolvedValue(true);
    mocks.resolveEventScope.mockResolvedValue({ status: "event_required", year: 2027, candidates: [event] });
    for (const path of ["/email/contacts/setup?year=2027", "/email/contacts/sync?year=2027", "/email/contacts/sync"]) {
      const r = await emailsAdminRouter.request(path, { method: "POST", headers });
      expect(r.status).toBe(409);
      expect(((await r.json()) as { code: string }).code).toBe("EVENT_REQUIRED");
    }
    expect(mocks.setup).not.toHaveBeenCalled();
    expect(mocks.contactSync).not.toHaveBeenCalled();
  });

  it("returns 409 EVENT_REQUIRED for an ambiguous year on recipients, composer and broadcasts", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event_required", year: 2027, candidates: [event] });
    const recipients = await post("/email/recipients", { isBuildWeek: true, year: 2027 });
    expect(recipients.status).toBe(409);
    expect(((await recipients.json()) as { code: string }).code).toBe("EVENT_REQUIRED");
    expect((await emailsAdminRouter.request("/email/composer-options?year=2027", { headers })).status).toBe(409);
    expect(
      (await post("/email/broadcasts", { subject: "Hi", body: "Content", filter: { isAttending: true }, year: 2027 }))
        .status,
    ).toBe(409);
    expect((await emailsAdminRouter.request("/email/history?year=2027", { headers })).status).toBe(409);
    expect(mocks.recipients).not.toHaveBeenCalled();
    expect(mocks.composer).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
    expect(mocks.history).not.toHaveBeenCalled();
  });

  it("sends a year-independent broadcast in an ambiguous active year, labelled with that year", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event_required", year: 2026, candidates: [event] });
    mocks.broadcast.mockResolvedValue({ success: true, sent: 1, failed: 0, total: 1 });
    const r = await post("/email/broadcasts", { subject: "Hi", body: "Content", filter: { tagIds: [ID] } });
    expect(r.status).toBe(200);
    expect(mocks.resolveEventScope).not.toHaveBeenCalled();
    expect(mocks.broadcast).toHaveBeenCalledWith(
      ORG,
      SELF_PROFILE_ID,
      { subject: "Hi", body: "Content", filter: { tagIds: [ID] } },
      { year: 2026 },
    );
  });

  it("still resolves an explicit event for a year-independent broadcast filter", async () => {
    mocks.resolveEventScope.mockResolvedValueOnce({ status: "event", event });
    mocks.broadcast.mockResolvedValue({ success: true, sent: 1, failed: 0, total: 1 });
    await post("/email/broadcasts", { subject: "Hi", body: "Content", filter: { roles: ["member"] }, eventId: EVENT });
    expect(mocks.broadcast).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, expect.anything(), {
      year: 2027,
      eventId: EVENT,
    });
  });

  it("refuses a broadcast whose audience is an archived event with 403 EVENT_READ_ONLY", async () => {
    // Arrange
    mocks.resolveEventScope.mockResolvedValueOnce({ status: "event", event: { ...event, status: "archived" } });

    // Act
    const r = await post("/email/broadcasts", {
      subject: "Thanks",
      body: "Content",
      filter: { isAttending: true },
      eventId: EVENT,
    });

    // Assert
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: "EVENT_READ_ONLY", details: { eventId: EVENT } });
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it("still sends a broadcast to a published event's audience", async () => {
    // Arrange
    mocks.resolveEventScope.mockResolvedValueOnce({ status: "event", event: { ...event, status: "published" } });
    mocks.broadcast.mockResolvedValue({ success: true, sent: 1, failed: 0, total: 1 });

    // Act
    const r = await post("/email/broadcasts", {
      subject: "Hi",
      body: "Content",
      filter: { isAttending: true },
      eventId: EVENT,
    });

    // Assert
    expect(r.status).toBe(200);
    expect(mocks.broadcast).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, expect.anything(), {
      year: 2027,
      eventId: EVENT,
    });
  });

  it("keeps reading an archived event's audience on recipients and history", async () => {
    // Arrange
    const archived = { status: "event", event: { ...event, status: "archived" } };
    mocks.resolveEventScope.mockResolvedValue(archived);
    mocks.recipients.mockResolvedValue([]);
    mocks.history.mockResolvedValue({ broadcasts: [] });

    // Act
    const recipients = await post("/email/recipients", { isAttending: true, eventId: EVENT });
    const history = await emailsAdminRouter.request(`/email/history?eventId=${EVENT}`, { headers });

    // Assert
    expect(recipients.status).toBe(200);
    expect(history.status).toBe(200);
  });

  it("loads the composer with unknown counts when the unscoped active year holds several events", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event_required", year: 2026, candidates: [event] });
    mocks.composer.mockResolvedValue({ tags: [], members: [], segmentCounts: {} });
    const r = await emailsAdminRouter.request("/email/composer-options?q=ad", { headers });
    expect(r.status).toBe(200);
    expect(mocks.composer).toHaveBeenCalledWith(ORG, "ad", null);
  });

  it("lists an explicit event's broadcast history", async () => {
    mocks.resolveEventScope.mockResolvedValueOnce({ status: "event", event });
    mocks.history.mockResolvedValue({ broadcasts: [] });
    const r = await emailsAdminRouter.request(`/email/history?eventId=${EVENT}`, { headers });
    expect(r.status).toBe(200);
    expect(mocks.history).toHaveBeenCalledWith(ORG, { year: 2027, eventId: EVENT });
  });

  it("lists the configured camp year's history when no scope is sent, never the clock year", async () => {
    mocks.history.mockResolvedValue({ broadcasts: [] });
    await emailsAdminRouter.request("/email/history", { headers });
    expect(mocks.resolveEventScope).toHaveBeenCalledWith({ orgId: ORG, year: 2026, eventId: undefined });
    expect(mocks.history).toHaveBeenCalledWith(ORG, { year: 2026 });
  });

  it("answers an unscoped history read with 400 when no camp year is configured", async () => {
    mocks.activeYear.mockResolvedValue(null);
    const r = await emailsAdminRouter.request("/email/history", { headers });
    expect(r.status).toBe(400);
    expect(mocks.history).not.toHaveBeenCalled();
  });

  it("returns 404 for an event outside the organization", async () => {
    mocks.resolveEventScope.mockResolvedValue({ status: "event_not_found", eventId: EVENT });
    expect((await post("/email/recipients", { isAttending: true, eventId: EVENT })).status).toBe(404);
    expect((await emailsAdminRouter.request(`/email/composer-options?eventId=${EVENT}`, { headers })).status).toBe(404);
    expect((await post("/email/broadcasts", { subject: "Hi", body: "Content", eventId: EVENT })).status).toBe(404);
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it("scopes composer counts to an explicit event", async () => {
    mocks.resolveEventScope.mockResolvedValueOnce({ status: "event", event });
    mocks.composer.mockResolvedValue({ tags: [], members: [], segmentCounts: {} });
    const r = await emailsAdminRouter.request(`/email/composer-options?eventId=${EVENT}`, { headers });
    expect(r.status).toBe(200);
    expect(mocks.composer).toHaveBeenCalledWith(ORG, undefined, { year: 2027, eventId: EVENT });
  });

  it("leaves composer counts unknown when no scope is sent and no camp year is configured", async () => {
    mocks.activeYear.mockResolvedValue(null);
    mocks.composer.mockResolvedValue({ tags: [], members: [], segmentCounts: {} });
    await emailsAdminRouter.request("/email/composer-options", { headers });
    expect(mocks.resolveEventScope).not.toHaveBeenCalled();
    expect(mocks.composer).toHaveBeenCalledWith(ORG, undefined, null);
  });

  it("sends a broadcast to an explicit event's audience", async () => {
    mocks.resolveEventScope.mockResolvedValueOnce({ status: "event", event });
    mocks.broadcast.mockResolvedValue({ success: true, sent: 1, failed: 0, total: 1 });
    const r = await post("/email/broadcasts", { subject: "Hi", body: "Content", eventId: EVENT });
    expect(r.status).toBe(200);
    expect(mocks.broadcast).toHaveBeenCalledWith(
      ORG,
      SELF_PROFILE_ID,
      { subject: "Hi", body: "Content" },
      { year: 2027, eventId: EVENT },
    );
  });

  it("refuses an event on a camp-wide provider segment", async () => {
    const r = await post("/email/broadcasts", { subject: "Hi", body: "Content", segmentKey: "admins", eventId: EVENT });
    expect(r.status).toBe(400);
    // The root-level refine's message reaches the client instead of a bare "Invalid request parameters".
    expect(((await r.json()) as { error: string; code: string }).error).toBe(
      "Provider segments are camp-wide; use a filter to target an event",
    );
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it("labels a segment broadcast with the active year without resolving an event", async () => {
    mocks.broadcast.mockResolvedValue({ success: true, sent: 1, failed: 0, total: 1 });
    await post("/email/broadcasts", { subject: "Hi", body: "Content", segmentKey: "admins" });
    expect(mocks.resolveEventScope).not.toHaveBeenCalled();
    expect(mocks.broadcast).toHaveBeenCalledWith(
      ORG,
      SELF_PROFILE_ID,
      { subject: "Hi", body: "Content", segmentKey: "admins" },
      { year: 2026 },
    );
  });
});
