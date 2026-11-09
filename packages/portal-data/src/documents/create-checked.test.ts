import { beforeEach, describe, expect, it, vi } from "vitest";

/** A document create refuses an archived event inside its transaction, in lock order (playa-0i3qp.11.2.43). */
const m = vi.hoisted(() => ({
  transaction: vi.fn(),
  orgLock: vi.fn(),
  writable: vi.fn(),
  create: vi.fn(),
  tx: { marker: "tx" },
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    transaction: (work: (tx: unknown) => unknown) => {
      m.transaction();
      return work(m.tx);
    },
  },
}));
vi.mock("@playa-os/db", () => ({ createDocument: m.create }));
vi.mock("../participation/org-lock", () => ({ lockOrgKeyShare: m.orgLock }));
vi.mock("../org/event-writable", () => ({ assertEventWritable: m.writable }));

const { createDocumentChecked } = await import("./create-checked");
const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors/errors");

const ORG = "11111111-1111-4111-8111-111111111111";
const EVENT = "22222222-2222-4222-8222-222222222222";
const input = { orgId: ORG, name: "Waiver", documentType: "waiver", year: 2027, eventId: EVENT };

beforeEach(() => {
  vi.clearAllMocks();
  m.orgLock.mockReset().mockResolvedValue(undefined);
  m.writable.mockReset().mockResolvedValue(undefined);
  m.create.mockReset().mockResolvedValue({ id: "doc-1" });
});

describe("createDocumentChecked", () => {
  it("takes the org, then the event, then inserts on the same transaction", async () => {
    // Act
    const row = await createDocumentChecked(input);

    // Assert
    expect(row).toEqual({ id: "doc-1" });
    expect(m.transaction).toHaveBeenCalledTimes(1);
    expect(m.orgLock).toHaveBeenCalledWith(m.tx, ORG);
    expect(m.writable).toHaveBeenCalledWith(m.tx, ORG, EVENT);
    expect(m.create).toHaveBeenCalledWith(input, m.tx);
    const [org] = m.orgLock.mock.invocationCallOrder;
    const [event] = m.writable.mock.invocationCallOrder;
    const [insert] = m.create.mock.invocationCallOrder;
    expect(org).toBeLessThan(event ?? 0);
    expect(event).toBeLessThan(insert ?? 0);
  });

  it("refuses an archived event without inserting", async () => {
    // Arrange
    m.writable.mockRejectedValue(new EventReadOnlyError(EVENT));

    // Act
    const attempt = createDocumentChecked(input);

    // Assert
    await expect(attempt).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(m.create).not.toHaveBeenCalled();
  });

  it("checks an annual document's null event, which passes", async () => {
    // Act
    await createDocumentChecked({ ...input, eventId: null });

    // Assert
    expect(m.writable).toHaveBeenCalledWith(m.tx, ORG, null);
    expect(m.create).toHaveBeenCalled();
  });
});
