import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  integration: vi.fn(),
  org: vi.fn(),
  profile: vi.fn(),
  credentials: vi.fn(),
  updateSet: vi.fn(),
  transaction: vi.fn(),
  txInsert: vi.fn(),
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
  resendKeys: [] as string[],
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: {
      orgIntegrations: { findFirst: m.integration },
      organizations: { findFirst: m.org },
      profiles: { findFirst: m.profile },
    },
    update: () => ({ set: (values: unknown) => ({ where: () => m.updateSet(values) }) }),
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
vi.mock("./resend-contacts", () => ({ setupResendContactSync: m.setup, syncAllContacts: m.syncAll }));
vi.mock("./sync-templates", () => ({ syncTemplatesToResend: vi.fn() }));
vi.mock("./admin-recipients", () => ({ getEmailRecipients: m.recipients }));
vi.mock("./retry-executor", () => ({ processDueRetries: vi.fn() }));
vi.mock("../queries/active-year", () => ({ getActiveCampYear: m.activeYear }));
vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: m.log }));

const { hasCampEmailSuperCapability, sendCampBroadcast, setupEmailContacts, syncEmailContacts } = await import(
  "./admin-marketing"
);

const integration = {
  id: "int-1",
  metadata: { fromAddress: "Camp <camp@example.com>", segmentIds: { allMembers: "seg-all" } },
};

beforeEach(() => {
  vi.clearAllMocks();
  m.resendKeys = [];
  m.integration.mockResolvedValue(integration);
  m.credentials.mockResolvedValue({ apiKey: "re_camp" });
  m.org.mockResolvedValue({ id: "org-1", slug: "waffles" });
  m.recipients.mockResolvedValue([{ id: "p1", name: "Ada Lovelace", email: "ada@example.com" }]);
  m.activeYear.mockResolvedValue(2030);
  m.txInsert.mockReturnValue({ values: vi.fn().mockResolvedValue(undefined) });
  m.txUpdate.mockReturnValue({ set: () => ({ where: vi.fn().mockResolvedValue(undefined) }) });
  m.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
    fn({ insert: m.txInsert, update: m.txUpdate }),
  );
  m.segmentsCreate.mockResolvedValue({ data: { id: "seg-new" }, error: null });
  m.contactsGet.mockResolvedValue({ data: null, error: { statusCode: 404, message: "missing" } });
  m.contactsCreate.mockResolvedValue({ data: { id: "c1" }, error: null });
  m.contactSegmentAdd.mockResolvedValue({ data: {}, error: null });
  m.broadcastsCreate.mockResolvedValue({ data: { id: "b1" }, error: null });
  m.syncAll.mockResolvedValue({ synced: 10, failed: 0, partial: false, resumeAfter: null, removalDone: true });
});

describe("camp marketing context", () => {
  it("requires an active Resend integration with an API key", async () => {
    m.integration.mockResolvedValueOnce(undefined);
    await expect(syncEmailContacts("org-1")).rejects.toMatchObject({ code: "validation" });
    m.credentials.mockResolvedValueOnce({ apiKey: "" });
    await expect(syncEmailContacts("org-1")).rejects.toMatchObject({ code: "validation" });
    m.org.mockResolvedValueOnce(undefined);
    await expect(syncEmailContacts("org-1")).rejects.toMatchObject({ code: "not_found" });
    expect(m.syncAll).not.toHaveBeenCalled();
  });
});

describe("syncEmailContacts", () => {
  it("syncs through the camp's own Resend client and segments within a deadline", async () => {
    const before = Date.now();
    await expect(syncEmailContacts("org-1")).resolves.toEqual({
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
    await expect(syncEmailContacts("org-1")).rejects.toThrow("Run contact setup before syncing contacts");
    expect(m.syncAll).not.toHaveBeenCalled();
  });

  it("reports a run that hit its time limit as skipped so the admin re-runs it", async () => {
    m.syncAll.mockResolvedValue({ synced: 4, failed: 1, partial: true, resumeAfter: null, removalDone: false });
    await expect(syncEmailContacts("org-1")).resolves.toMatchObject({
      skipped: true,
      cursor: expect.any(String),
      message: expect.stringContaining("run the sync again"),
    });
  });

  it("round-trips the cursor of a partial run so the next call resumes after it", async () => {
    const lastId = "33333333-3333-4333-8333-333333333333";
    m.syncAll.mockResolvedValueOnce({ synced: 4, failed: 0, partial: true, resumeAfter: lastId, removalDone: true });
    const first = await syncEmailContacts("org-1");
    expect(first.cursor).toEqual(expect.any(String));
    expect(first.cursor).not.toContain(lastId);

    m.syncAll.mockResolvedValueOnce({ synced: 6, failed: 0, partial: false, resumeAfter: null, removalDone: true });
    await expect(syncEmailContacts("org-1", { cursor: first.cursor })).resolves.toMatchObject({
      synced: 6,
      skipped: false,
      cursor: null,
    });
    expect(m.syncAll.mock.calls[1]?.[0]).toMatchObject({ after: lastId, removalDone: true });
  });

  it("carries an unfinished removal pass in the cursor so the next call redoes removal", async () => {
    m.syncAll.mockResolvedValueOnce({ synced: 0, failed: 0, partial: true, resumeAfter: null, removalDone: false });
    const first = await syncEmailContacts("org-1");
    await syncEmailContacts("org-1", { cursor: first.cursor });
    expect(m.syncAll.mock.calls[1]?.[0]).toMatchObject({ after: null, removalDone: false });
  });

  it("rejects a malformed cursor before touching Resend", async () => {
    for (const cursor of ["not-a-cursor", Buffer.from(JSON.stringify({ v: 1, after: "x" })).toString("base64url")]) {
      await expect(syncEmailContacts("org-1", { cursor })).rejects.toMatchObject({ code: "validation" });
    }
    expect(m.syncAll).not.toHaveBeenCalled();
  });
});

describe("setupEmailContacts", () => {
  it("prefixes segments with the camp slug and stores their ids on the integration", async () => {
    m.setup.mockResolvedValue({ segmentIds: { allMembers: "seg-1" }, failedSegments: [] });
    await expect(setupEmailContacts("org-1")).resolves.toEqual({
      segmentIds: { allMembers: "seg-1" },
      failedSegments: [],
    });
    expect(m.setup).toHaveBeenCalledWith(expect.objectContaining({ prefix: "[waffles] " }));
    expect(m.updateSet).toHaveBeenCalledTimes(1);
  });
});

describe("sendCampBroadcast", () => {
  const input = { subject: "Hello", body: "Plain body" };

  it("refuses a missing or header-injecting from address", async () => {
    for (const fromAddress of [undefined, "a@example.com\r\nBcc: x@example.com"]) {
      m.integration.mockResolvedValueOnce({ ...integration, metadata: { ...integration.metadata, fromAddress } });
      await expect(sendCampBroadcast("org-1", "actor", input)).rejects.toMatchObject({ code: "validation" });
    }
    expect(m.transaction).not.toHaveBeenCalled();
  });

  it("refuses an empty audience and an unconfigured segment before recording anything", async () => {
    m.recipients.mockResolvedValueOnce([]);
    await expect(sendCampBroadcast("org-1", "actor", input)).rejects.toThrow("No recipients");
    await expect(sendCampBroadcast("org-1", "actor", { ...input, segmentKey: "admins" })).rejects.toThrow(
      "Segment admins is not configured",
    );
    expect(m.transaction).not.toHaveBeenCalled();
    expect(m.broadcastsCreate).not.toHaveBeenCalled();
  });

  it("sends to a configured segment without preparing individual contacts", async () => {
    await expect(sendCampBroadcast("org-1", "actor", { ...input, segmentKey: "allMembers" })).resolves.toEqual({
      success: true,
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

  it("builds a one-off audience from filtered recipients, creating missing contacts and linking existing ones", async () => {
    m.recipients.mockResolvedValue([
      { id: "p1", name: "Ada Lovelace", email: "ada@example.com" },
      { id: "p2", name: "Grace", email: "grace@example.com" },
    ]);
    m.contactsGet
      .mockResolvedValueOnce({ data: null, error: { statusCode: 404, message: "missing" } })
      .mockResolvedValueOnce({ data: { id: "existing" }, error: null });
    await expect(sendCampBroadcast("org-1", "actor", { ...input, filter: { status: ["active"] } })).resolves.toEqual({
      success: true,
      sent: 2,
      failed: 0,
      total: 2,
    });
    expect(m.recipients).toHaveBeenCalledWith("org-1", { status: ["active"] });
    expect(m.contactsCreate).toHaveBeenCalledWith(
      expect.objectContaining({ email: "ada@example.com", firstName: "Ada", segments: [{ id: "seg-new" }] }),
    );
    expect(m.contactSegmentAdd).toHaveBeenCalledWith({ contactId: "existing", segmentId: "seg-new" });
    expect(m.broadcastsCreate).toHaveBeenCalledWith(expect.objectContaining({ segmentId: "seg-new" }));
  });

  it("fails loudly when a recipient lookup errors for a reason other than not-found", async () => {
    m.contactsGet.mockResolvedValue({ data: null, error: { statusCode: 500, message: "boom" } });
    await expect(sendCampBroadcast("org-1", "actor", input)).rejects.toThrow("Failed to read recipient: boom");
    expect(m.broadcastsCreate).not.toHaveBeenCalled();
  });

  it("throws when Resend rejects the broadcast and only logs a failed post-send audit", async () => {
    m.broadcastsCreate.mockResolvedValueOnce({ data: null, error: { message: "unverified domain" } });
    await expect(sendCampBroadcast("org-1", "actor", input)).rejects.toThrow("unverified domain");

    let call = 0;
    m.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => {
      call++;
      if (call === 2) throw new Error("audit write failed");
      return fn({ insert: m.txInsert, update: m.txUpdate });
    });
    await expect(sendCampBroadcast("org-1", "actor", input)).resolves.toMatchObject({ success: true });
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
