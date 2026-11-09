import { beforeEach, describe, expect, it, vi } from "vitest";

/** Annotation writes behind the application event's archived check, in lock-lattice order. */
const m = vi.hoisted(() => ({ tx: { tag: "tx" }, lock: vi.fn(), writable: vi.fn() }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { transaction: vi.fn((work: (tx: unknown) => Promise<unknown>) => work(m.tx)) },
}));
vi.mock("@playa-os/portal-data/applications/event-write-lock", () => ({ lockApplicationForEventWrite: m.lock }));
vi.mock("./event-writable", () => ({ assertRowEventWritable: m.writable }));

const { withWritableApplicationEvent } = await import("./application-event-writable");
const { EventReadOnlyError } = await import("@playa-os/portal-infra/errors");

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const APP_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  m.lock.mockReset().mockResolvedValue({ eventId: EVENT_ID });
  m.writable.mockReset().mockResolvedValue(undefined);
});

describe("withWritableApplicationEvent (ADR-128/132)", () => {
  it("locks the org and the application, then checks its event, then writes on the same transaction", async () => {
    // Arrange
    const write = vi.fn().mockResolvedValue("written");

    // Act
    const result = await withWritableApplicationEvent(ORG_ID, APP_ID, write);

    // Assert
    expect(result).toBe("written");
    expect(m.lock).toHaveBeenCalledWith(m.tx, ORG_ID, APP_ID);
    expect(m.writable).toHaveBeenCalledWith(m.tx, ORG_ID, EVENT_ID);
    expect(write).toHaveBeenCalledWith(m.tx);
    const [rowLock] = m.lock.mock.invocationCallOrder;
    const [eventCheck] = m.writable.mock.invocationCallOrder;
    const [written] = write.mock.invocationCallOrder;
    expect(rowLock).toBeLessThan(eventCheck);
    expect(eventCheck).toBeLessThan(written);
  });

  it("refuses an archived event without writing", async () => {
    // Arrange
    m.writable.mockRejectedValue(new EventReadOnlyError(EVENT_ID));
    const write = vi.fn();

    // Act
    const attempt = withWritableApplicationEvent(ORG_ID, APP_ID, write);

    // Assert
    await expect(attempt).rejects.toBeInstanceOf(EventReadOnlyError);
    expect(write).not.toHaveBeenCalled();
  });

  it("checks an annual application's null event, which passes", async () => {
    // Arrange
    m.lock.mockResolvedValue({ eventId: null });

    // Act
    await withWritableApplicationEvent(ORG_ID, APP_ID, vi.fn());

    // Assert
    expect(m.writable).toHaveBeenCalledWith(m.tx, ORG_ID, null);
  });

  it("leaves a missing application to the write's own not_found", async () => {
    // Arrange
    m.lock.mockResolvedValue(null);
    const write = vi.fn().mockResolvedValue({ ok: false, code: "not_found" });

    // Act
    const result = await withWritableApplicationEvent(ORG_ID, APP_ID, write);

    // Assert
    expect(result).toEqual({ ok: false, code: "not_found" });
    expect(m.writable).not.toHaveBeenCalled();
  });
});
