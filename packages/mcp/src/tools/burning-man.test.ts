import { __resetPlayaCaches } from "@playa-os/shared/playa";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { bmPlayaStats, getBmEventByUid, listBmArt, listBmCamps, listBmEvents } from "./burning-man";

const request = vi.fn<typeof fetch>();
const events = [
  {
    uid: "night",
    year: 2026,
    title: "Night class",
    hosted_by_camp: "c1",
    event_type: { label: "Class" },
    occurrence_set: [{ start_time: "2026-08-26T06:00:00Z", end_time: "2026-08-26T07:00:00Z" }],
    contact: "private@example.com",
  },
  {
    uid: "day",
    year: 2026,
    title: "Morning",
    occurrence_set: [{ start_time: "2026-08-26T17:00:00Z", end_time: "2026-08-26T18:00:00Z" }],
  },
];
beforeEach(() => {
  __resetPlayaCaches();
  vi.stubEnv("BURNING_MAN_API_KEY", "test-key");
  vi.stubGlobal("fetch", request);
  request.mockReset();
  request.mockImplementation(async (url) => {
    const path = new URL(String(url)).pathname;
    return new Response(
      JSON.stringify(
        path.endsWith("/event")
          ? events
          : path.endsWith("/camp")
            ? [{ uid: "c1", year: 2026, name: "Waffles", accepting_campers: true, contact_email: "hidden@example.com" }]
            : [{ uid: "a1", year: 2026, name: "Temple", artist: "Builder" }],
      ),
    );
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe("MCP official Burning Man data", () => {
  it("filters by host name, local day and wrapping hour window without leaking contact fields", async () => {
    const result = await listBmEvents({
      year: 2026,
      query: "waffles class",
      eventType: "Class",
      day: "2026-08-25",
      startHourFrom: 22,
      startHourTo: 2,
      limit: 1,
    });
    expect(result.total).toBe(1);
    expect(result.items[0]).toMatchObject({ uid: "night", hostedByCampName: "Waffles" });
    expect(result.items[0]).not.toHaveProperty("contact");
    expect(result.availability).toMatchObject({ stale: false, source: "https://api.burningman.org" });
    await listBmEvents({ year: 2026 });
    expect(request).toHaveBeenCalledTimes(3);
  });
  it("applies hour and day to the same occurrence and uses exclusive upper bound", async () => {
    const result = await listBmEvents({ year: 2026, day: "2026-08-26", startHourFrom: 22, startHourTo: 2 });
    expect(result.total).toBe(0);
    expect((await listBmEvents({ year: 2026, startHourFrom: 9, startHourTo: 10 })).total).toBe(0);
  });
  it("treats a dated wrapping window as that evening and the following morning", async () => {
    const occurrences = [
      { uid: "previous-night", start: "2026-09-01T08:00:00Z" },
      { uid: "evening", start: "2026-09-02T05:00:00Z" },
      { uid: "following-morning", start: "2026-09-02T08:00:00Z" },
      { uid: "upper-bound", start: "2026-09-02T09:00:00Z" },
      { uid: "too-late", start: "2026-09-03T08:00:00Z" },
    ];
    request.mockImplementation(
      async (url) =>
        new Response(
          JSON.stringify(
            new URL(String(url)).pathname.endsWith("/event")
              ? occurrences.map(({ uid, start }) => ({
                  uid,
                  year: 2026,
                  title: uid,
                  occurrence_set: [{ start_time: start, end_time: start }],
                }))
              : [],
          ),
        ),
    );
    const result = await listBmEvents({ year: 2026, day: "2026-09-01", startHourFrom: 22, startHourTo: 2 });
    expect(result.items.map((event) => event.uid)).toEqual(["evening", "following-morning"]);
  });
  it("keeps primary events available when optional name enrichment fails, with an explicit warning", async () => {
    request.mockImplementation(async (url) =>
      new URL(String(url)).pathname.endsWith("/event")
        ? new Response(JSON.stringify(events))
        : new Response("unavailable", { status: 503 }),
    );
    const result = await listBmEvents({ year: 2026 });
    expect(result.total).toBe(2);
    expect(result.items[0].hostedByCampName).toBeNull();
    expect(result.availability.warnings).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Camp names unavailable"),
        expect.stringContaining("Art names unavailable"),
      ]),
    );
    const filtered = await listBmEvents({ year: 2026, query: "waffles" });
    expect(filtered.total).toBe(0);
    expect(filtered.availability.warnings?.join(" ")).toContain("host-name keyword matches may be incomplete");
  });
  it("supports event archives before the camp/art API exists", async () => {
    request.mockImplementation(
      async () => new Response(JSON.stringify([{ uid: "old", year: 2012, title: "Archive event" }])),
    );
    const result = await listBmEvents({ year: 2012 });
    expect(result.items[0]).toMatchObject({ uid: "old", hostedByCampName: null });
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("filters camp and art records and strips source contact fields", async () => {
    const camps = await listBmCamps({ year: 2026, acceptingCampersOnly: true });
    expect(camps.total).toBe(1);
    expect(camps.items[0]).not.toHaveProperty("contact_email");
    expect((await listBmArt({ year: 2026, query: "builder" })).total).toBe(1);
  });
  it("computes orientation statistics from the same cached data", async () => {
    const stats = await bmPlayaStats(2026);
    expect(stats.totals).toEqual({ events: 2, camps: 1, art: 1 });
    expect(stats.startHours).toContainEqual({ hour: 23, count: 1 });
    expect(stats.topHostCamps).toEqual([{ name: "Waffles", events: 1 }]);
    expect(request).toHaveBeenCalledTimes(3);
  });
  it("returns a fetch record from the requested year and reports failures explicitly", async () => {
    expect(await getBmEventByUid("night", 2026)).toMatchObject({ uid: "night", dataStatus: { stale: false } });
    request.mockImplementation(async () => new Response("denied", { status: 403 }));
    await expect(listBmArt({ year: 2025 })).rejects.toThrow("unavailable (403)");
  });
});
