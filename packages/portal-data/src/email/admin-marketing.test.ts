import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  integration: vi.fn(),
  org: vi.fn(),
  profile: vi.fn(),
  credentials: vi.fn(),
  updateSet: vi.fn(),
  transaction: vi.fn(),
  txInsert: vi.fn(),
  txValues: vi.fn(),
  txExecute: vi.fn(),
  txUpdate: vi.fn(),
  recipients: vi.fn(),
  setup: vi.fn(),
  syncAll: vi.fn(),
  activeYear: vi.fn(),
  log: vi.fn(),
  segmentsCreate: vi.fn(),
  contactsGet: vi.fn(),
  contactsCreate: vi.fn(),
  contactSegmentAdd: vi.fn(),
  broadcastsCreate: vi.fn(),
  event: vi.fn(),
  createSegments: vi.fn(),
  /** The org's newest active camp year, as `member_dues_status` reads it. */
  duesYear: vi.fn(),
  resendKeys: [] as string[],
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      orgIntegrations: { findFirst: m.integration },
      organizations: { findFirst: m.org },
      profiles: { findFirst: m.profile },
    },
    update: () => ({ set: (values: unknown) => ({ where: () => ({ returning: () => m.updateSet(values) }) }) }),
    // Events end in limit(); the dues-view year orders first, then limits.
    select: () => ({ from: () => ({ where: () => ({ limit: m.event, orderBy: () => ({ limit: m.duesYear }) }) }) }),
    transaction: m.transaction,
  },
}));
vi.mock("resend", () => ({
  Resend: class {
    constructor(key: string) {
      m.resendKeys.push(key);
    }
    segments = { create: m.segmentsCreate };
    contacts = { get: m.contactsGet, create: m.contactsCreate, segments: { add: m.contactSegmentAdd } };
    broadcasts = { create: m.broadcastsCreate };
  },
}));
vi.mock("react-email", () => ({ render: vi.fn().mockResolvedValue("<p>html</p>") }));
vi.mock("./templates/broadcast", () => ({ BroadcastEmail: vi.fn(() => null) }));
vi.mock("./email-content", () => ({
  getEmailSendProps: vi.fn().mockResolvedValue({ templateContent: null, baseContent: {} }),
}));
vi.mock("./providers/resolve", () => ({ resolveCredentials: m.credentials }));
vi.mock("./resend-client", () => ({ enqueueResend: (fn: () => unknown) => fn() }));
vi.mock("./resend-contacts", async (original) => ({
  ...(await original<typeof import("./resend-contacts")>()),
  setupResendContactSync: m.setup,
  syncAllContacts: m.syncAll,
  createResendSegments: m.createSegments,
}));
vi.mock("./sync-templates", () => ({ syncTemplatesToResend: vi.fn() }));
vi.mock("./admin-recipients", () => ({ getEmailRecipients: m.recipients }));
vi.mock("./retry-executor", () => ({ processDueRetries: vi.fn() }));
vi.mock("../settings/camp-year-lifecycle-reads", () => ({ getActiveYear: m.activeYear }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: m.log }));

const { hasCampEmailSuperCapability, sendCampBroadcast, setupEmailContacts, syncEmailContacts } = await import(
  "./admin-marketing"
);

const ANNUAL = { year: 2030 };
const EVENT_ID = "44444444-4444-4444-8444-444444444444";
const BURN = { id: EVENT_ID, slug: "burn", name: "Burn" };
const EVENT_SCOPE = { year: 2030, eventId: EVENT_ID };

const integration = {
  id: "int-1",
  metadata: { fromAddress: "Camp <camp@example.com>", segmentIds: { allMembers: "seg-all" } },
};

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.PLAYAOS_DEMO_MODE;
  m.resendKeys = [];
  m.integration.mockResolvedValue(integration);
  m.credentials.mockResolvedValue({ apiKey: "re_camp" });
  m.org.mockResolvedValue({ id: "org-1", slug: "waffles" });
  m.recipients.mockResolvedValue([{ id: "p1", name: "Ada Lovelace", email: "ada@example.com" }]);
  m.activeYear.mockResolvedValue({ year: 2030 });
  m.txValues.mockResolvedValue(undefined);
  m.txExecute.mockReset().mockResolvedValue([{ enabled: true }]);
  // RETURNING yields no row unless a test stores metadata, so stores fall back to what they wrote.
  m.updateSet.mockReset().mockResolvedValue([]);
  m.txInsert.mockReturnValue({ values: m.txValues });
  m.txUpdate.mockReturnValue({ set: () => ({ where: vi.fn().mockResolvedValue(undefined) }) });
  m.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
    fn({ insert: m.txInsert, update: m.txUpdate, execute: m.txExecute }),
  );
  m.segmentsCreate.mockResolvedValue({ data: { id: "seg-new" }, error: null });
  m.contactsGet.mockResolvedValue({ data: null, error: { statusCode: 404, message: "missing" } });
  m.contactsCreate.mockResolvedValue({ data: { id: "c1" }, error: null });
  m.contactSegmentAdd.mockResolvedValue({ data: {}, error: null });
  m.broadcastsCreate.mockResolvedValue({ data: { id: "b1" }, error: null });
  m.event.mockResolvedValue([BURN]);
  m.duesYear.mockResolvedValue([{ year: 2030 }]);
  m.createSegments.mockResolvedValue({ segmentIds: {}, failedSegments: [] });
  m.syncAll.mockResolvedValue({ synced: 10, failed: 0, partial: false, resumeAfter: null, removalDone: true });
});

describe("camp marketing context", () => {
  it("requires an active Resend integration with an API key", async () => {
    m.integration.mockResolvedValueOnce(undefined);
    await expect(syncEmailContacts("org-1", ANNUAL)).rejects.toMatchObject({ code: "validation" });
    m.credentials.mockResolvedValueOnce({ apiKey: "" });
    await expect(syncEmailContacts("org-1", ANNUAL)).rejects.toMatchObject({ code: "validation" });
    m.org.mockResolvedValueOnce(undefined);
    await expect(syncEmailContacts("org-1", ANNUAL)).rejects.toMatchObject({ code: "not_found" });
    expect(m.syncAll).not.toHaveBeenCalled();
  });
});

describe("syncEmailContacts", () => {
  it("refuses an annual sync for a year other than the configured camp year, before any write (#2374 review)", async () => {
    // member_dues_status reads only the newest active camp year, so 2029 would get 2030's dues.
    await expect(syncEmailContacts("org-1", { year: 2029 })).rejects.toMatchObject({
      code: "validation",
      message: expect.stringContaining("configured camp year"),
    });
    m.duesYear.mockResolvedValueOnce([]);
    await expect(syncEmailContacts("org-1", ANNUAL)).rejects.toMatchObject({ code: "validation" });
    await expect(setupEmailContacts("org-1", { year: 2029 })).rejects.toMatchObject({ code: "validation" });
    expect(m.syncAll).not.toHaveBeenCalled();
    expect(m.setup).not.toHaveBeenCalled();
    expect(m.updateSet).not.toHaveBeenCalled();
  });

  it("syncs an event outside the configured camp year, its dues being the event's own", async () => {
    m.duesYear.mockResolvedValue([{ year: 2031 }]);
    m.integration.mockResolvedValue({
      ...integration,
      metadata: { ...integration.metadata, segmentIdsByScope: { [`event:${EVENT_ID}`]: { unpaidDues: "seg-e" } } },
    });
    await expect(syncEmailContacts("org-1", EVENT_SCOPE)).resolves.toMatchObject({ synced: 10 });
    expect(m.syncAll).toHaveBeenCalledWith(
      expect.objectContaining({ scope: { year: 2030, event: { ...BURN, propertySuffix: "burn_44444444" } } }),
    );
  });

  it("syncs through the camp's own Resend client and segments within a deadline", async () => {
    const before = Date.now();
    await expect(syncEmailContacts("org-1", ANNUAL)).resolves.toEqual({
      synced: 10,
      failed: 0,
      skipped: false,
      cursor: null,
      message: "Synced 10 contacts.",
    });
    expect(m.resendKeys).toEqual(["re_camp"]);
    const args = m.syncAll.mock.calls[0]?.[0];
    expect(args).toMatchObject({ orgId: "org-1", segmentIds: { allMembers: "seg-all" } });
    expect(args.deadlineAt).toBeGreaterThan(before);
    expect(args.after).toBeNull();
    expect(args.removalDone).toBe(false);
  });

  it("refuses to sync before contact setup has created segments", async () => {
    m.integration.mockResolvedValue({ ...integration, metadata: {} });
    await expect(syncEmailContacts("org-1", ANNUAL)).rejects.toThrow("Run contact setup before syncing contacts");
    expect(m.syncAll).not.toHaveBeenCalled();
  });

  it("reports a run that hit its time limit as skipped so the admin re-runs it", async () => {
    m.syncAll.mockResolvedValue({ synced: 4, failed: 1, partial: true, resumeAfter: null, removalDone: false });
    await expect(syncEmailContacts("org-1", ANNUAL)).resolves.toMatchObject({
      skipped: true,
      cursor: expect.any(String),
      message: expect.stringContaining("run the sync again"),
    });
  });

  it("round-trips the cursor of a partial run so the next call resumes after it", async () => {
    const lastId = "33333333-3333-4333-8333-333333333333";
    m.syncAll.mockResolvedValueOnce({ synced: 4, failed: 0, partial: true, resumeAfter: lastId, removalDone: true });
    const first = await syncEmailContacts("org-1", ANNUAL);
    expect(first.cursor).toEqual(expect.any(String));
    expect(first.cursor).not.toContain(lastId);

    m.syncAll.mockResolvedValueOnce({ synced: 6, failed: 0, partial: false, resumeAfter: null, removalDone: true });
    await expect(syncEmailContacts("org-1", ANNUAL, { cursor: first.cursor })).resolves.toMatchObject({
      synced: 6,
      skipped: false,
      cursor: null,
    });
    expect(m.syncAll.mock.calls[1]?.[0]).toMatchObject({ after: lastId, removalDone: true });
  });

  it("carries an unfinished removal pass in the cursor so the next call redoes removal", async () => {
    m.syncAll.mockResolvedValueOnce({ synced: 0, failed: 0, partial: true, resumeAfter: null, removalDone: false });
    const first = await syncEmailContacts("org-1", ANNUAL);
    await syncEmailContacts("org-1", ANNUAL, { cursor: first.cursor });
    expect(m.syncAll.mock.calls[1]?.[0]).toMatchObject({ after: null, removalDone: false });
  });

  it("rejects a malformed cursor before touching Resend", async () => {
    for (const cursor of ["not-a-cursor", Buffer.from(JSON.stringify({ v: 1, after: "x" })).toString("base64url")]) {
      await expect(syncEmailContacts("org-1", ANNUAL, { cursor })).rejects.toMatchObject({ code: "validation" });
    }
    expect(m.syncAll).not.toHaveBeenCalled();
  });
});

describe("setupEmailContacts", () => {
  it("prefixes segments with the camp slug and stores their ids on the integration", async () => {
    m.setup.mockResolvedValue({ segmentIds: { allMembers: "seg-1" }, failedSegments: [] });
    m.updateSet.mockResolvedValue([{ metadata: { segmentIds: { allMembers: "seg-1" } } }]);
    await expect(setupEmailContacts("org-1", ANNUAL)).resolves.toEqual({
      segmentIds: { allMembers: "seg-1" },
      failedSegments: [],
      scope: "year:2030",
    });
    expect(m.setup).toHaveBeenCalledWith(expect.objectContaining({ prefix: "[waffles] " }));
    expect(m.updateSet).toHaveBeenCalledTimes(1);
  });
});

describe("event-scoped contact setup and sync (playa-0i3qp.11.4.13)", () => {
  const cursorOf = (payload: Record<string, unknown>) => Buffer.from(JSON.stringify(payload)).toString("base64url");

  it("syncs an event with the camp-wide segments plus its own, never the annual ones", async () => {
    m.integration.mockResolvedValue({
      ...integration,
      metadata: {
        segmentIds: { allMembers: "seg-all", admins: "seg-admins", unpaidDues: "seg-annual-unpaid" },
        segmentIdsByScope: { [`event:${EVENT_ID}`]: { unpaidDues: "seg-burn-unpaid" } },
      },
    });
    await syncEmailContacts("org-1", EVENT_SCOPE);
    expect(m.syncAll.mock.calls[0]?.[0]).toMatchObject({
      scope: { year: 2030, event: { ...BURN, propertySuffix: "burn_44444444" } },
      segmentIds: { allMembers: "seg-all", admins: "seg-admins", unpaidDues: "seg-burn-unpaid" },
    });
  });

  it("syncs a year with no scoped entry from the legacy segment ids, as before events", async () => {
    m.integration.mockResolvedValue({
      ...integration,
      metadata: { segmentIds: { allMembers: "seg-all", unpaidDues: "seg-unpaid", outstandingRsvp: "seg-rsvp" } },
    });
    await syncEmailContacts("org-1", ANNUAL);
    expect(m.syncAll.mock.calls[0]?.[0]).toMatchObject({
      scope: { year: 2030 },
      segmentIds: { allMembers: "seg-all", unpaidDues: "seg-unpaid" },
    });
  });

  it("refuses an event sync before that event's setup", async () => {
    await expect(syncEmailContacts("org-1", EVENT_SCOPE)).rejects.toThrow(
      "Run contact setup for this event before syncing its contacts",
    );
    expect(m.syncAll).not.toHaveBeenCalled();
  });

  it("answers not_found for an event outside the camp", async () => {
    m.event.mockResolvedValue([]);
    await expect(syncEmailContacts("org-1", EVENT_SCOPE)).rejects.toMatchObject({ code: "not_found" });
  });

  it("rejects a v1 cursor, which predates scoped sync", async () => {
    const v1 = cursorOf({ v: 1, after: null, removalDone: true });
    await expect(syncEmailContacts("org-1", ANNUAL, { cursor: v1 })).rejects.toMatchObject({
      code: "validation",
      message: expect.stringContaining("start a fresh sync"),
    });
    expect(m.syncAll).not.toHaveBeenCalled();
  });

  it("rejects a cursor from another scope", async () => {
    const other = cursorOf({ v: 2, scope: `event:${EVENT_ID}`, after: null, removalDone: true });
    await expect(syncEmailContacts("org-1", ANNUAL, { cursor: other })).rejects.toThrow(
      "The contact sync cursor belongs to another event or year",
    );
  });

  it("sets up an event's own segments and the camp-wide ones the camp lacks", async () => {
    m.integration.mockResolvedValue({ ...integration, metadata: { segmentIds: { allMembers: "seg-all" } } });
    m.setup.mockResolvedValue({ segmentIds: { unpaidDues: "seg-burn-unpaid" }, failedSegments: [] });
    m.createSegments.mockResolvedValue({ segmentIds: { admins: "seg-admins" }, failedSegments: [] });

    m.updateSet.mockResolvedValue([
      {
        metadata: {
          segmentIds: { allMembers: "seg-all", admins: "seg-admins" },
          segmentIdsByScope: {
            [`event:${EVENT_ID}`]: { unpaidDues: "seg-burn-unpaid", propertySuffix: "burn_44444444" },
          },
        },
      },
    ]);

    await expect(setupEmailContacts("org-1", EVENT_SCOPE)).resolves.toEqual({
      segmentIds: { allMembers: "seg-all", admins: "seg-admins", unpaidDues: "seg-burn-unpaid" },
      failedSegments: [],
      scope: `event:${EVENT_ID}`,
    });
    expect(m.setup).toHaveBeenCalledWith(
      expect.objectContaining({ prefix: "[waffles] ", event: { ...BURN, propertySuffix: "burn_44444444" } }),
    );
    expect(m.createSegments).toHaveBeenCalledWith(expect.anything(), [{ key: "admins", name: "[waffles] Admins" }]);
    expect(m.updateSet).toHaveBeenCalledTimes(1);
  });
});

describe("event contact setup under concurrency and renames (#2374 review)", () => {
  const KEY = `event:${EVENT_ID}`;
  const params = () =>
    m.updateSet.mock.calls.flatMap(([values]) =>
      new PgDialect().sqlToQuery((values as { metadata: never }).metadata).params.map(String),
    );

  it("stores no empty id for a failed segment and returns the ids as stored", async () => {
    m.integration.mockResolvedValue({ ...integration, metadata: {} });
    m.setup.mockResolvedValue({
      segmentIds: { unpaidDues: "", needsTicket: "seg-ticket" },
      failedSegments: ["Unpaid"],
    });
    m.createSegments.mockResolvedValue({
      segmentIds: { allMembers: "seg-mine", admins: "" },
      failedSegments: ["Admins"],
    });
    // Another setup stored allMembers first; this one's id loses, and the stored one comes back.
    m.updateSet.mockResolvedValue([
      {
        metadata: {
          segmentIds: { allMembers: "seg-first" },
          segmentIdsByScope: { [KEY]: { needsTicket: "seg-ticket", propertySuffix: "burn_44444444" } },
        },
      },
    ]);

    await expect(setupEmailContacts("org-1", EVENT_SCOPE)).resolves.toEqual({
      segmentIds: { allMembers: "seg-first", needsTicket: "seg-ticket" },
      failedSegments: ["Unpaid", "Admins"],
      scope: KEY,
    });
    expect(params()).toContain(JSON.stringify({ allMembers: "seg-mine" }));
    expect(params()).toContain(JSON.stringify({ needsTicket: "seg-ticket", propertySuffix: "burn_44444444" }));
  });

  it("reuses the stored suffix when the event's slug changed after setup", async () => {
    m.event.mockResolvedValue([{ ...BURN, slug: "renamed-burn" }]);
    m.integration.mockResolvedValue({
      ...integration,
      metadata: { segmentIdsByScope: { [KEY]: { unpaidDues: "seg-e", propertySuffix: "burn_44444444" } } },
    });
    m.setup.mockResolvedValue({ segmentIds: { unpaidDues: "seg-e" }, failedSegments: [] });

    await setupEmailContacts("org-1", EVENT_SCOPE);
    await syncEmailContacts("org-1", EVENT_SCOPE);

    expect(m.setup.mock.calls[0]?.[0]).toMatchObject({ event: { propertySuffix: "burn_44444444" } });
    expect(m.syncAll.mock.calls[0]?.[0]).toMatchObject({ scope: { event: { propertySuffix: "burn_44444444" } } });
  });

  it("computes, stores and reuses a suffix for an entry set up before suffixes were stored", async () => {
    m.integration.mockResolvedValue({
      ...integration,
      metadata: { segmentIdsByScope: { [KEY]: { unpaidDues: "seg-e" } } },
    });
    m.updateSet.mockResolvedValue([
      { metadata: { segmentIdsByScope: { [KEY]: { unpaidDues: "seg-e", propertySuffix: "burn_44444444" } } } },
    ]);

    await syncEmailContacts("org-1", EVENT_SCOPE);

    expect(m.updateSet).toHaveBeenCalledTimes(1);
    expect(params()).toContain("burn_44444444");
    expect(m.syncAll.mock.calls[0]?.[0]).toMatchObject({ scope: { event: { propertySuffix: "burn_44444444" } } });
  });
});

describe("sendCampBroadcast", () => {
  const input = { subject: "Hello", body: "Plain body" };

  it("refuses to create broadcasts in demo mode", async () => {
    process.env.PLAYAOS_DEMO_MODE = "1";

    await expect(sendCampBroadcast("org-1", "actor", input, ANNUAL)).rejects.toMatchObject({ code: "validation" });
    delete process.env.PLAYAOS_DEMO_MODE;
    expect(m.integration).not.toHaveBeenCalled();
    expect(m.transaction).not.toHaveBeenCalled();
    expect(m.broadcastsCreate).not.toHaveBeenCalled();
  });

  it("refuses a missing or header-injecting from address", async () => {
    for (const fromAddress of [undefined, "a@example.com\r\nBcc: x@example.com"]) {
      m.integration.mockResolvedValueOnce({ ...integration, metadata: { ...integration.metadata, fromAddress } });
      await expect(sendCampBroadcast("org-1", "actor", input, ANNUAL)).rejects.toMatchObject({ code: "validation" });
    }
    expect(m.transaction).not.toHaveBeenCalled();
  });

  it("refuses an empty audience and an unconfigured segment before recording anything", async () => {
    m.recipients.mockResolvedValueOnce([]);
    await expect(sendCampBroadcast("org-1", "actor", input, ANNUAL)).rejects.toThrow("No recipients");
    await expect(sendCampBroadcast("org-1", "actor", { ...input, segmentKey: "admins" }, ANNUAL)).rejects.toThrow(
      "Segment admins is not configured",
    );
    expect(m.transaction).not.toHaveBeenCalled();
    expect(m.broadcastsCreate).not.toHaveBeenCalled();
  });

  it("sends to a configured segment without preparing individual contacts", async () => {
    await expect(sendCampBroadcast("org-1", "actor", { ...input, segmentKey: "allMembers" }, ANNUAL)).resolves.toEqual({
      success: true,
      status: "sent",
      broadcastId: expect.any(String),
      sent: 0,
      failed: 0,
      total: 0,
    });
    expect(m.recipients).not.toHaveBeenCalled();
    expect(m.segmentsCreate).not.toHaveBeenCalled();
    expect(m.broadcastsCreate).toHaveBeenCalledWith(
      expect.objectContaining({ segmentId: "seg-all", from: "Camp <camp@example.com>", send: true }),
    );
  });

  it("atomically queues the frozen filtered audience without contacting the provider", async () => {
    const orgId = "11111111-1111-4111-8111-111111111111";
    m.recipients.mockResolvedValue([
      { id: "p1", name: "Ada", email: "ada@example.com" },
      { id: "p2", name: "Grace", email: "grace@example.com" },
    ]);
    const result = await sendCampBroadcast(orgId, "actor", { ...input, filter: { status: ["active"] } }, ANNUAL);
    expect(result).toEqual({
      success: true,
      status: "queued",
      broadcastId: expect.any(String),
      sent: 0,
      failed: 0,
      total: 2,
    });
    expect(m.recipients).toHaveBeenCalledWith(orgId, { status: ["active"] }, 5_001, ANNUAL);
    expect(m.transaction).toHaveBeenCalledTimes(1);
    expect(m.txValues.mock.calls[0][0]).toMatchObject({
      id: result.broadcastId,
      orgId,
      year: 2030,
      preparationStatus: "queued",
      preparationData: { html: "<p>html</p>", from: "Camp <camp@example.com>" },
    });
    expect(m.txValues.mock.calls[1][0]).toEqual([
      { orgId, broadcastId: result.broadcastId, userId: "p1", email: "ada@example.com", sentAt: null },
      { orgId, broadcastId: result.broadcastId, userId: "p2", email: "grace@example.com", sentAt: null },
    ]);
    expect(m.txExecute).toHaveBeenCalledTimes(2);
    expect(m.contactsGet).not.toHaveBeenCalled();
    expect(m.segmentsCreate).not.toHaveBeenCalled();
    expect(m.broadcastsCreate).not.toHaveBeenCalled();
  });

  it("targets and records the resolved event scope (ADR-132)", async () => {
    const orgId = "11111111-1111-4111-8111-111111111111";
    const scope = { year: 2031, eventId: "33333333-3333-4333-8333-333333333333" };
    m.recipients.mockResolvedValue([{ id: "p1", name: "Ada", email: "ada@example.com" }]);
    await sendCampBroadcast(orgId, "actor", { ...input, filter: { isAttending: true } }, scope);
    expect(m.recipients).toHaveBeenCalledWith(orgId, { isAttending: true }, 5_001, scope);
    expect(m.txValues.mock.calls[0][0]).toMatchObject({ year: 2031, eventId: scope.eventId });
  });

  it("rejects an oversized audience without saving a truncated snapshot", async () => {
    m.recipients.mockResolvedValue(
      Array.from({ length: 5_001 }, (_, index) => ({ id: `p${index}`, name: "Member", email: `${index}@example.com` })),
    );
    await expect(
      sendCampBroadcast("11111111-1111-4111-8111-111111111111", "actor", input, ANNUAL),
    ).rejects.toMatchObject({
      code: "validation",
    });
    expect(m.recipients).toHaveBeenCalledWith(expect.any(String), {}, 5_001, ANNUAL);
    expect(m.transaction).not.toHaveBeenCalled();
    expect(m.broadcastsCreate).not.toHaveBeenCalled();
  });

  it("rejects custom broadcasts before writing when background sending is disabled", async () => {
    m.txExecute.mockResolvedValueOnce([{ enabled: false }]);
    await expect(
      sendCampBroadcast("11111111-1111-4111-8111-111111111111", "actor", input, ANNUAL),
    ).rejects.toMatchObject({
      code: "validation",
      message: "Background broadcast sending is not enabled yet",
    });
    expect(m.txValues).not.toHaveBeenCalled();
    expect(m.broadcastsCreate).not.toHaveBeenCalled();
  });

  it("does not report success if the atomic queue write fails", async () => {
    m.txExecute.mockResolvedValueOnce([{ enabled: true }]).mockRejectedValueOnce(new Error("queue unavailable"));
    await expect(sendCampBroadcast("11111111-1111-4111-8111-111111111111", "actor", input, ANNUAL)).rejects.toThrow(
      "queue unavailable",
    );
    expect(m.broadcastsCreate).not.toHaveBeenCalled();
  });

  it("throws when Resend rejects the broadcast and only logs a failed post-send audit", async () => {
    m.broadcastsCreate.mockResolvedValueOnce({ data: null, error: { message: "unverified domain" } });
    await expect(sendCampBroadcast("org-1", "actor", { ...input, segmentKey: "allMembers" }, ANNUAL)).rejects.toThrow(
      "unverified domain",
    );

    let call = 0;
    m.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      call++;
      if (call === 2) throw new Error("audit write failed");
      return fn({ insert: m.txInsert, update: m.txUpdate, execute: m.txExecute });
    });
    await expect(
      sendCampBroadcast("org-1", "actor", { ...input, segmentKey: "allMembers" }, ANNUAL),
    ).resolves.toMatchObject({
      success: true,
    });
    expect(m.log).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ action: "email.broadcast.acceptedAudit" }),
    );
  });
});

describe("hasCampEmailSuperCapability", () => {
  it("allows a super_admin role or admin role grant and nothing else", async () => {
    m.profile.mockResolvedValueOnce({ role: "super_admin", adminRoles: [] });
    await expect(hasCampEmailSuperCapability("org-1", "p1")).resolves.toBe(true);
    m.profile.mockResolvedValueOnce({ role: "admin", adminRoles: ["super_admin"] });
    await expect(hasCampEmailSuperCapability("org-1", "p1")).resolves.toBe(true);
    m.profile.mockResolvedValueOnce({ role: "admin", adminRoles: ["finance"] });
    await expect(hasCampEmailSuperCapability("org-1", "p1")).resolves.toBe(false);
    m.profile.mockResolvedValueOnce(undefined);
    await expect(hasCampEmailSuperCapability("org-1", "p1")).resolves.toBe(false);
  });
});
