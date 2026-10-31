import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  snapshot: vi.fn(),
  transaction: vi.fn(),
  select: vi.fn(),
  update: vi.fn(),
  context: vi.fn(),
  segment: vi.fn(),
  contact: vi.fn(),
  createContact: vi.fn(),
  addContact: vi.fn(),
  draft: vi.fn(),
  send: vi.fn(),
  get: vi.fn(),
  writes: [] as Array<Record<string, unknown>>,
}));
vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    query: { emailBroadcasts: { findFirst: m.snapshot } },
    transaction: m.transaction,
  },
}));
vi.mock("./marketing-context", () => ({ marketingContext: m.context }));
vi.mock("./resend-client", () => ({ enqueueResend: (fn: () => unknown) => fn() }));

const { processBroadcastPreparation } = await import("./broadcast-preparation");
const orgId = "11111111-1111-4111-8111-111111111111";
const broadcastId = "22222222-2222-4222-8222-222222222222";
const frozen = { html: "<p>Hello</p>", text: "Hello", from: "camp@example.com", name: "Camp update" };
let row: Record<string, unknown>;
let recipientSelections: unknown[][];

beforeEach(() => {
  vi.resetAllMocks();
  delete process.env.PLAYAOS_DEMO_MODE;
  m.writes = [];
  row = {
    id: broadcastId,
    orgId,
    subject: "Hello",
    sentAt: null,
    preparationStatus: "queued",
    preparationData: { ...frozen },
  };
  recipientSelections = [[], []];
  m.snapshot.mockImplementation(async () => ({ preparationStatus: row.preparationStatus }));
  m.select.mockImplementation(() => {
    let table: unknown;
    const chain = {
      from: (value: unknown) => {
        table = value;
        return chain;
      },
      leftJoin: () => chain,
      where: () => chain,
      for: () => chain,
      orderBy: () => chain,
      limit: async () => {
        const { emailBroadcasts } = await import("@playa-os/db/schema/email");
        return table === emailBroadcasts ? [row] : (recipientSelections.shift() ?? []);
      },
    };
    return chain;
  });
  m.update.mockImplementation((table: unknown) => ({
    set: (values: Record<string, unknown>) => ({
      where: async () => {
        m.writes.push(values);
        const { emailBroadcasts } = await import("@playa-os/db/schema/email");
        if (table === emailBroadcasts) Object.assign(row, values);
      },
    }),
  }));
  m.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn({ select: m.select, update: m.update }));
  m.context.mockResolvedValue({
    resend: {
      segments: { create: m.segment },
      contacts: { get: m.contact, create: m.createContact, segments: { add: m.addContact } },
      broadcasts: { create: m.draft, send: m.send, get: m.get },
    },
  });
  m.segment.mockResolvedValue({ data: { id: "segment" }, error: null });
  m.contact.mockResolvedValue({ data: null, error: { statusCode: 404 } });
  m.createContact.mockResolvedValue({ data: { id: "contact" }, error: null });
  m.addContact.mockResolvedValue({ data: {}, error: null });
  m.draft.mockResolvedValue({ data: { id: "provider" }, error: null });
  m.send.mockImplementation(async () => {
    expect(row.preparationStatus).toBe("send_pending");
    expect(row.preparationData).toMatchObject({ providerBroadcastId: "provider", sendStartedAt: expect.any(String) });
    return { data: { id: "provider" }, error: null };
  });
});
const run = () => processBroadcastPreparation({ orgId, broadcastId, deadlineAt: Date.now() + 30_000 });

describe("durable broadcast preparation", () => {
  it("marks queued broadcast work failed without contacting Resend in demo mode", async () => {
    process.env.PLAYAOS_DEMO_MODE = "1";

    await expect(run()).resolves.toEqual({ done: true, progressed: true, prepared: 0 });
    delete process.env.PLAYAOS_DEMO_MODE;

    expect(row.preparationStatus).toBe("failed");
    expect(row.preparationError).toBe("External email is disabled in demo mode");
    expect(m.context).not.toHaveBeenCalled();
    expect(m.send).not.toHaveBeenCalled();
  });

  it("creates an unsent draft and commits send intent before provider acceptance", async () => {
    recipientSelections = [[{ id: "r1", email: "ada@example.com", name: "Ada Lovelace" }], []];
    await expect(run()).resolves.toMatchObject({ done: true });
    expect(m.createContact).toHaveBeenCalledWith(
      { email: "ada@example.com", firstName: "Ada", segments: [{ id: "segment" }] },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(m.draft).toHaveBeenCalledWith(
      expect.objectContaining({ send: false, html: frozen.html }),
      expect.any(Object),
    );
    expect(m.send).toHaveBeenCalledTimes(1);
    expect(row.preparationStatus).toBe("sent");
    expect(m.writes.some((value) => value.preparedAt)).toBe(true);
  });

  it("returns progress for a continuation without sending before the audience is complete", async () => {
    recipientSelections = [[{ id: "r1", email: "ada@example.com", name: "Ada" }], [{ id: "r2" }]];
    await expect(run()).resolves.toEqual({ done: false, progressed: true, prepared: 1 });
    expect(row.preparationStatus).toBe("preparing");
    expect(row.preparationData).toMatchObject({ segmentId: "segment" });
    expect(m.send).not.toHaveBeenCalled();
    expect(m.draft).not.toHaveBeenCalled();
  });

  it("does not reset deferral progress when an existing ready broadcast exhausts its budget", async () => {
    row.preparationStatus = "ready";
    row.preparationData = { ...frozen, segmentId: "segment", providerBroadcastId: "provider" };
    const clock = vi.spyOn(Date, "now").mockReturnValueOnce(0).mockReturnValue(1000);
    try {
      await expect(processBroadcastPreparation({ orgId, broadcastId, deadlineAt: 500 })).resolves.toEqual({
        done: false,
        progressed: false,
        prepared: 0,
      });
      expect(m.writes).toHaveLength(0);
      expect(m.send).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });

  it("commits earlier recipient progress before a later provider failure", async () => {
    recipientSelections = [
      [
        { id: "r1", email: "ada@example.com" },
        { id: "r2", email: "grace@example.com" },
      ],
    ];
    m.contact
      .mockResolvedValueOnce({ data: null, error: { statusCode: 404 } })
      .mockResolvedValueOnce({ data: null, error: { statusCode: 503 } });
    await expect(run()).rejects.toThrow("503");
    expect(m.writes.filter((value) => value.preparedAt)).toHaveLength(1);
    expect(row.preparationStatus).toBe("failed");
    expect(m.send).not.toHaveBeenCalled();
  });

  it("acknowledges an already completed broadcast without requiring provider credentials", async () => {
    row.preparationStatus = "sent";
    await expect(run()).resolves.toEqual({ done: true, progressed: false, prepared: 0 });
    expect(m.context).not.toHaveBeenCalled();
    expect(m.send).not.toHaveBeenCalled();
  });

  it.each(["sent", "queued"])("reconciles an ambiguous send reported as %s without sending again", async (status) => {
    m.send.mockRejectedValueOnce(new Error("lost response"));
    await expect(run()).rejects.toThrow("lost response");
    expect(row.preparationStatus).toBe("uncertain");
    row.preparationData = {
      ...(row.preparationData as object),
      sendStartedAt: new Date(Date.now() - 180_000).toISOString(),
    };
    m.get.mockResolvedValue({ data: { status }, error: null });
    await expect(run()).resolves.toMatchObject({ done: true });
    expect(m.send).toHaveBeenCalledTimes(1);
    expect(m.draft).toHaveBeenCalledTimes(1);
    expect(m.get).toHaveBeenCalledWith("provider", expect.any(Object));
  });

  it("keeps an uncertain draft for manual reconciliation if the provider still reports draft", async () => {
    row.preparationStatus = "uncertain";
    row.preparationData = { ...frozen, providerBroadcastId: "provider" };
    m.get.mockResolvedValue({ data: { status: "draft" }, error: null });
    await expect(run()).rejects.toThrow("remains uncertain");
    expect(m.send).not.toHaveBeenCalled();
    expect(m.draft).not.toHaveBeenCalled();
  });

  it("retries the same draft after a definitive provider rejection", async () => {
    m.send.mockResolvedValueOnce({ data: null, error: { statusCode: 429 } });
    await expect(run()).rejects.toThrow("429");
    expect(row.preparationStatus).toBe("failed");
    await expect(run()).resolves.toMatchObject({ done: true });
    expect(m.draft).toHaveBeenCalledTimes(1);
    expect(m.send).toHaveBeenCalledTimes(2);
  });

  it("refuses to adopt an old synchronous broadcast without preparation metadata", async () => {
    row.preparationStatus = null;
    row.preparationData = null;
    await expect(run()).rejects.toMatchObject({ code: "not_found" });
    expect(m.send).not.toHaveBeenCalled();
    expect(m.segment).not.toHaveBeenCalled();
  });
});
