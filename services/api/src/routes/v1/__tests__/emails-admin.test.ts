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
vi.mock("@playa-os/portal-data/email/admin-recipients", () => ({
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
    expect(mocks.recipients).toHaveBeenCalledWith(ORG, filter);
  });
  it("binds broadcast sender to authenticated actor and refuses conflicting audiences", async () => {
    mocks.broadcast.mockResolvedValue({ success: true, sent: 1, failed: 0, total: 1 });
    const r = await emailsAdminRouter.request("/email/broadcasts", {
      method: "POST",
      headers,
      body: JSON.stringify({ subject: "Hi", body: "Content" }),
    });
    expect(r.status).toBe(200);
    expect(mocks.broadcast).toHaveBeenCalledWith(ORG, SELF_PROFILE_ID, { subject: "Hi", body: "Content" });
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
    expect(mocks.contactSync).toHaveBeenCalledWith(ORG, { cursor: null });
  });
  it("passes a resume cursor through to the contact sync", async () => {
    mocks.super.mockResolvedValue(true);
    mocks.contactSync.mockResolvedValue({ synced: 2, failed: 0, skipped: true, cursor: "next", message: "partial" });
    const r = await emailsAdminRouter.request("/email/contacts/sync?cursor=abc", { method: "POST", headers });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ skipped: true, cursor: "next" });
    expect(mocks.contactSync).toHaveBeenCalledWith(ORG, { cursor: "abc" });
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
