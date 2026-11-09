import { beforeEach, describe, expect, it, vi } from "vitest";

/** The org, then the application row, in lock-lattice order (event-row-lock-order.md). */
const m = vi.hoisted(() => {
  const locks: string[] = [];
  const results: unknown[][] = [];
  const tx = {
    select: vi.fn(() => ({
      from: () => ({
        where: () => ({
          limit: () => ({
            for: vi.fn(async (strength: string) => {
              locks.push(strength);
              return results.shift() ?? [];
            }),
          }),
        }),
      }),
    })),
  };
  return { tx, locks, results };
});

const { lockApplicationForEventWrite } = await import("./event-write-lock");
const { NotFoundError } = await import("@playa-os/portal-infra/errors/errors");

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const APP_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const EVENT_ID = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  m.locks.length = 0;
  m.results.length = 0;
});

describe("lockApplicationForEventWrite", () => {
  it("locks the org FOR KEY SHARE, then the application FOR NO KEY UPDATE, and returns its event", async () => {
    // Arrange
    m.results.push([{ id: ORG_ID }], [{ eventId: EVENT_ID }]);

    // Act
    const application = await lockApplicationForEventWrite(m.tx as never, ORG_ID, APP_ID);

    // Assert
    expect(application).toEqual({ eventId: EVENT_ID });
    expect(m.locks).toEqual(["key share", "no key update"]);
  });

  it("returns an annual application's null event", async () => {
    // Arrange
    m.results.push([{ id: ORG_ID }], [{ eventId: null }]);

    // Act
    const application = await lockApplicationForEventWrite(m.tx as never, ORG_ID, APP_ID);

    // Assert
    expect(application).toEqual({ eventId: null });
  });

  it("returns null for an application missing from the org", async () => {
    // Arrange
    m.results.push([{ id: ORG_ID }], []);

    // Act
    const application = await lockApplicationForEventWrite(m.tx as never, ORG_ID, APP_ID);

    // Assert
    expect(application).toBeNull();
  });

  it("throws NotFoundError for a missing org without locking an application", async () => {
    // Act
    const attempt = lockApplicationForEventWrite(m.tx as never, ORG_ID, APP_ID);

    // Assert
    await expect(attempt).rejects.toBeInstanceOf(NotFoundError);
    expect(m.locks).toEqual(["key share"]);
  });
});
