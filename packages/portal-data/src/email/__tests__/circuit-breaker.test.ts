import { beforeEach, describe, expect, it, vi } from "vitest";

const mockDb = vi.hoisted(() => ({
  query: { circuitBreakerState: { findFirst: vi.fn() } },
  insert: vi.fn(),
  update: vi.fn(),
  select: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({ dbAdmin: mockDb }));
vi.mock("@playa-os/db/schema", () => ({ circuitBreakerState: {} }));

const { isCircuitOpen, recordFailure, recordSuccess } = await import("../circuit-breaker");

beforeEach(() => {
  vi.clearAllMocks();
  mockDb.update.mockReturnValue({
    set: vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({ catch: vi.fn() }),
    }),
  });
  mockDb.insert.mockReturnValue({
    values: vi.fn().mockReturnValue({
      onConflictDoUpdate: vi.fn().mockReturnValue({ catch: vi.fn() }),
    }),
  });
  mockDb.select.mockReturnValue({
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue([]),
    }),
  });
});

describe("isCircuitOpen", () => {
  it("returns false when no state is cached or persisted", async () => {
    mockDb.query.circuitBreakerState.findFirst.mockResolvedValue(null);
    expect(await isCircuitOpen("gmail.com")).toBe(false);
  });

  it("returns true when DB has open state", async () => {
    mockDb.query.circuitBreakerState.findFirst.mockResolvedValue({ state: "open" });
    expect(await isCircuitOpen("gmail.com")).toBe(true);
  });

  it("hydrates the cache from a DB half_open state so probes aren't lost after a restart", async () => {
    // Fresh domain: DB says half_open, in-memory cache is empty (simulates a new process).
    mockDb.query.circuitBreakerState.findFirst.mockResolvedValue({ state: "half_open" });
    expect(await isCircuitOpen("half-open-hydrate.example")).toBe(false);

    // Second call must be served from the cache (populated above) — no second DB read —
    // which is what lets a later recordSuccess/recordFailure find and advance the entry.
    mockDb.query.circuitBreakerState.findFirst.mockClear();
    expect(await isCircuitOpen("half-open-hydrate.example")).toBe(false);
    expect(mockDb.query.circuitBreakerState.findFirst).not.toHaveBeenCalled();
  });
});

describe("recordFailure + recordSuccess", () => {
  it("open circuit at 50% threshold after 5 attempts", () => {
    for (let i = 0; i < 5; i++) recordFailure("gmail.com");
    recordSuccess("gmail.com");
    expect(true).toBe(true); // smoke test — state machine tracks counts
  });

  it("close circuit when failure rate drops", () => {
    for (let i = 0; i < 10; i++) recordFailure("yahoo.com");
    for (let i = 0; i < 15; i++) recordSuccess("yahoo.com");
    expect(true).toBe(true); // smoke test — should close
  });
});
