import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as playa from "./playa";
import { __resetPlayaCaches, fetchPlayaResource, readBmYear } from "./playa";

const fetchMock = vi.fn<typeof fetch>();
const event = { uid: "event-1", year: 2026, title: "Sunrise", occurrence_set: [] };
beforeEach(() => {
  __resetPlayaCaches();
  vi.stubEnv("BURNING_MAN_API_KEY", "private-key");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const ok = (data: unknown) => new Response(JSON.stringify(data), { headers: { "content-type": "application/json" } });
describe("on-demand Burning Man cache", () => {
  it("coalesces cold requests, caches by resource/year and isolates caller mutations", async () => {
    fetchMock.mockImplementation(async () => ok([event]));
    const [a, b] = await Promise.all([fetchPlayaResource("event", 2026), fetchPlayaResource("event", 2026)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.burningman.org/api/event?year=2026",
      expect.objectContaining({
        headers: { "X-API-Key": "private-key", Accept: "application/json" },
        redirect: "error",
      }),
    );
    a.items[0].title = "mutated";
    expect(b.items[0].title).toBe("Sunrise");
    expect((await fetchPlayaResource("event", 2026)).items[0].title).toBe("Sunrise");
    fetchMock.mockImplementation(async () => ok([{ ...event, year: 2025 }]));
    await fetchPlayaResource("event", 2025);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("refreshes after one hour and exposes bounded stale fallback with retry backoff", async () => {
    fetchMock.mockResolvedValueOnce(ok([event]));
    const first = await fetchPlayaResource("event", 2026);
    await vi.advanceTimersByTimeAsync(3_600_000);
    fetchMock.mockImplementation(async () => new Response("upstream secret body", { status: 503 }));
    const stale = await fetchPlayaResource("event", 2026);
    expect(stale).toMatchObject({ fetchedAt: first.fetchedAt, stale: true });
    await fetchPlayaResource("event", 2026);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(24 * 3_600_000);
    await expect(fetchPlayaResource("event", 2026)).rejects.toThrow("unavailable (503)");
  });
  it.each([{}, [{ nope: true }], [{ ...event, year: 2025 }]])(
    "does not cache invalid payload %j or turn it into an empty success",
    async (payload) => {
      fetchMock.mockImplementation(async () => ok(payload));
      await expect(fetchPlayaResource("event", 2026)).rejects.toThrow("invalid");
      fetchMock.mockImplementation(async () => ok([]));
      expect((await fetchPlayaResource("event", 2026)).items).toEqual([]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );
  it("deduplicates official uid/year records before caching and counting", async () => {
    fetchMock.mockResolvedValue(ok([event, { ...event, title: "Updated title" }]));
    const data = await fetchPlayaResource("event", 2026);
    expect(data.items).toHaveLength(1);
    expect(data.items[0].title).toBe("Updated title");
  });
  it("fails explicitly without a key", async () => {
    vi.stubEnv("BURNING_MAN_API_KEY", "");
    await expect(fetchPlayaResource("camp", 2026)).rejects.toThrow("not configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("bounds response size and cancels oversized bodies", async () => {
    fetchMock.mockImplementation(
      async () => new Response("[]", { headers: { "content-length": String(11 * 1024 * 1024) } }),
    );
    await expect(fetchPlayaResource("event", 2026)).rejects.toThrow("exceeds cache limit");
  });
  it("aborts an upstream timeout without caching failure", async () => {
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))),
    );
    const outcome = expect(fetchPlayaResource("event", 2026)).rejects.toThrow("request failed");
    await vi.advanceTimersByTimeAsync(10_000);
    await outcome;
  });
  it.each([
    { age: 3_600_000, eligible: true },
    { age: 24 * 3_600_000, eligible: false },
  ])("handles saturated downloads with cached age $age (eligible=$eligible)", async ({ age, eligible }) => {
    fetchMock.mockResolvedValueOnce(ok([event]));
    const first = await fetchPlayaResource("event", 2026);
    vi.setSystemTime(Date.now() + age);
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))),
    );
    const flights = Array.from({ length: 6 }, (_, index) =>
      fetchPlayaResource("event", 2020 + index).catch((error: unknown) => error),
    );
    try {
      if (eligible) {
        await expect(fetchPlayaResource("event", 2026)).resolves.toMatchObject({
          stale: true,
          fetchedAt: first.fetchedAt,
        });
        await expect(fetchPlayaResource("event", 2026)).resolves.toMatchObject({ stale: true });
      } else {
        await expect(fetchPlayaResource("event", 2026)).rejects.toThrow("busy");
      }
      await expect(fetchPlayaResource("event", 2027)).rejects.toThrow("busy");
      expect(fetchMock).toHaveBeenCalledTimes(7);
    } finally {
      await vi.advanceTimersByTimeAsync(10_000);
      await Promise.all(flights);
    }
  });
  it("evicts old entries instead of growing without bound", async () => {
    fetchMock.mockImplementation(async (url) =>
      ok([{ ...event, year: Number(new URL(String(url)).searchParams.get("year")) }]),
    );
    for (let year = 2020; year <= 2026; year++) await fetchPlayaResource("event", year);
    await fetchPlayaResource("event", 2020);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });
});

describe("official API coverage", () => {
  it("accepts nullable occurrence fields and event type labels documented by upstream", async () => {
    fetchMock.mockResolvedValue(
      ok([
        { ...event, event_type: { label: null, abbr: null }, occurrence_set: [{ start_time: null, end_time: null }] },
      ]),
    );
    await expect(fetchPlayaResource("event", 2026)).resolves.toMatchObject({
      items: [{ event_type: { label: null }, occurrence_set: [{ start_time: null, end_time: null }] }],
    });
  });
  it("fetches and caches mutant vehicles, preserving tags and rejecting pre-2026 years", async () => {
    fetchMock.mockImplementation(async () =>
      ok([{ uid: "a6BVI000000AbCdE1AB", name: "Tortoise", year: 2026, tags: ["solar"], images: [] }]),
    );
    await expect(fetchPlayaResource("mv", 2025)).rejects.toThrow("Invalid Burning Man year");
    await expect(fetchPlayaResource("mv", 2026)).resolves.toMatchObject({
      items: [{ name: "Tortoise", tags: ["solar"] }],
    });
    await fetchPlayaResource("mv", 2026);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.burningman.org/api/mv?year=2026");
  });
  it.each(["camp", "art", "mv", "event"] as const)(
    "validates and caches %s details independently of year lists",
    async (resource) => {
      const uid = resource === "event" ? "long-event-uid-string" : "a2IVI0000008m7V2AQ";
      fetchMock.mockImplementation(async () => ok({ uid, year: 2026, name: "Public name", title: "Public title" }));
      const first = await playa.fetchPlayaRecord(resource, uid);
      expect(first.item).toMatchObject({ uid, year: 2026 });
      expect(first.stale).toBe(false);
      await playa.fetchPlayaRecord(resource, uid);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe(`https://api.burningman.org/api/${resource}/${uid}`);
    },
  );
  it("distinguishes missing details from upstream errors and rejects wrong identities", async () => {
    fetchMock.mockResolvedValueOnce(new Response("missing", { status: 404 }));
    await expect(playa.fetchPlayaRecord("event", "missing")).resolves.toMatchObject({ item: null, stale: false });
    fetchMock.mockResolvedValueOnce(ok({ ...event, uid: "wrong" }));
    await expect(playa.fetchPlayaRecord("event", "requested")).rejects.toThrow("invalid");
    fetchMock.mockResolvedValueOnce(new Response("secret", { status: 503 }));
    await expect(playa.fetchPlayaRecord("event", "requested")).rejects.toThrow("unavailable (503)");
  });
  it("rejects path injection and malformed non-event UIDs before fetching", async () => {
    for (const uid of ["../camp", "bad?id=1", "a/b", "", "hello\nworld"]) {
      await expect(playa.fetchPlayaRecord("event", uid)).rejects.toThrow("Invalid Burning Man");
    }
    await expect(playa.fetchPlayaRecord("camp", "short")).rejects.toThrow("Invalid Burning Man");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("uses the same bounded stale fallback for individual records", async () => {
    fetchMock.mockResolvedValueOnce(ok(event));
    const first = await playa.fetchPlayaRecord("event", event.uid);
    await vi.advanceTimersByTimeAsync(3_600_000);
    fetchMock.mockImplementation(async () => new Response("failed", { status: 503 }));
    await expect(playa.fetchPlayaRecord("event", event.uid)).resolves.toMatchObject({
      item: event,
      fetchedAt: first.fetchedAt,
      stale: true,
    });
    await vi.advanceTimersByTimeAsync(24 * 3_600_000);
    await expect(playa.fetchPlayaRecord("event", event.uid)).rejects.toThrow("unavailable");
  });
});

describe("default year", () => {
  const readEvents = (year: number) => fetchPlayaResource("event", year).then(({ items }) => ({ year, items }));
  const years = () => fetchMock.mock.calls.map(([url]) => Number(new URL(String(url)).searchParams.get("year")));
  const upstream = (responses: Record<number, () => Response>) =>
    fetchMock.mockImplementation(async (url) => {
      const year = Number(new URL(String(url)).searchParams.get("year"));
      return responses[year]();
    });
  const notFound = () => new Response("missing", { status: 404 });
  beforeEach(() => {
    vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
  });

  it("uses the current year once it is published", async () => {
    upstream({ 2027: () => ok([{ ...event, year: 2027 }]) });
    await expect(readBmYear(undefined, readEvents)).resolves.toMatchObject({ year: 2027 });
    expect(years()).toEqual([2027]);
  });
  it("falls back one year on a 404 and remembers the 404 for ten minutes", async () => {
    upstream({ 2027: notFound, 2026: () => ok([event]) });
    await expect(readBmYear(undefined, readEvents)).resolves.toMatchObject({ year: 2026, items: [{ uid: "event-1" }] });
    await readBmYear(undefined, readEvents);
    expect(years()).toEqual([2027, 2026]);
    upstream({ 2027: () => ok([{ ...event, year: 2027 }]) });
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await expect(readBmYear(undefined, readEvents)).resolves.toMatchObject({ year: 2027 });
    expect(years()).toEqual([2027, 2026, 2027]);
  });
  it("never changes an explicit year", async () => {
    upstream({ 2027: notFound });
    await expect(readBmYear(2027, readEvents)).rejects.toThrow("unavailable (404)");
    expect(years()).toEqual([2027]);
  });
  it("goes back at most one year", async () => {
    upstream({ 2027: notFound, 2026: notFound });
    await expect(readBmYear(undefined, readEvents)).rejects.toThrow("unavailable (404)");
    expect(years()).toEqual([2027, 2026]);
  });
  it.each([401, 403, 429, 500, 503])(
    "surfaces a %i instead of falling back, and does not remember it",
    async (status) => {
      upstream({ 2027: () => new Response("no", { status }) });
      await expect(readBmYear(undefined, readEvents)).rejects.toThrow(`unavailable (${status})`);
      await expect(readBmYear(undefined, readEvents)).rejects.toThrow(`unavailable (${status})`);
      expect(years()).toEqual([2027, 2027]);
    },
  );
  it("surfaces a missing key and a network failure", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    await expect(readBmYear(undefined, readEvents)).rejects.toThrow("request failed");
    expect(years()).toEqual([2027]);
    vi.stubEnv("BURNING_MAN_API_KEY", "");
    await expect(readBmYear(undefined, readEvents)).rejects.toThrow("not configured");
  });
  it("surfaces an outage of the earlier year", async () => {
    upstream({ 2027: notFound, 2026: () => new Response("no", { status: 503 }) });
    await expect(readBmYear(undefined, readEvents)).rejects.toThrow("unavailable (503)");
  });
  it("keeps a current year that is published but empty", async () => {
    upstream({ 2027: () => ok([]) });
    await expect(readBmYear(undefined, readEvents)).resolves.toEqual({ year: 2027, items: [] });
    expect(years()).toEqual([2027]);
  });
});
