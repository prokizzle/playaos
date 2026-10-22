import { __resetPlayaCaches } from "@playa-os/shared/playa";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as bm from "./burning-man";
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
            : path.endsWith("/art")
              ? [{ uid: "a1", year: 2026, name: "Temple", artist: "Builder" }]
              : [],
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
    expect(stats.totals).toEqual({ events: 2, camps: 1, art: 1, mutantVehicles: 0 });
    expect(stats.startHours).toContainEqual({ hour: 23, count: 1 });
    expect(stats.topHostCamps).toEqual([{ name: "Waffles", events: 1 }]);
    expect(request).toHaveBeenCalledTimes(4);
  });
  it("returns a fetch record from the requested year and reports failures explicitly", async () => {
    expect(await getBmEventByUid("night", 2026)).toMatchObject({ uid: "night", dataStatus: { stale: false } });
    request.mockImplementation(async () => new Response("denied", { status: 403 }));
    await expect(listBmArt({ year: 2025 })).rejects.toThrow("unavailable (403)");
  });
});

describe("complete official discovery", () => {
  it("paginates tied names deterministically without losing results", async () => {
    request.mockImplementation(
      async () => new Response(JSON.stringify(["z", "b", "a"].map((uid) => ({ uid, year: 2026, name: "Temple" })))),
    );
    const first = await listBmArt({ year: 2026, limit: 2 });
    expect(first).toMatchObject({ total: 3, nextOffset: 2 });
    expect(first.items.map((i) => i.uid)).toEqual(["a", "b"]);
    const last = await listBmArt({ year: 2026, offset: 2, limit: 2 });
    expect(last).toMatchObject({ total: 3, nextOffset: null });
    expect(last.items.map((i) => i.uid)).toEqual(["z"]);
  });
  it("filters art by category/program and exposes public participation metadata", async () => {
    request.mockImplementation(
      async () =>
        new Response(
          JSON.stringify([
            {
              uid: "a",
              year: 2026,
              name: "Temple",
              category: "Open Playa",
              program: "Honorarium",
              guided_tours: true,
              needs_volunteers: true,
              self_guided_tour_map: true,
              donation_link: "https://example.com/donate",
              contact_email: "private",
            },
            { uid: "b", year: 2026, name: "Other", category: "Esplanade", program: "Other" },
          ]),
        ),
    );
    const page = await listBmArt({
      year: 2026,
      category: "Open Playa",
      program: "Honorarium",
      needsVolunteers: true,
      guidedTours: true,
      selfGuidedTourMap: true,
    });
    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({
      category: "Open Playa",
      program: "Honorarium",
      needsVolunteers: true,
      guidedTours: true,
      selfGuidedTourMap: true,
      donationLink: "https://example.com/donate",
    });
    expect(JSON.stringify(page)).not.toContain("private");
  });
  it("returns vehicle images, tags and authors with keyword/tag filtering", async () => {
    request.mockImplementation(
      async () =>
        new Response(
          JSON.stringify([
            {
              uid: "a6BVI000000AbCdE1AB",
              year: 2026,
              name: "Tortoise",
              tags: ["solar"],
              artist: "Ada",
              images: [{ thumbnail_url: "https://example.com/image" }],
              contact_email: "private",
            },
            { uid: "b6BVI000000AbCdE1AB", year: 2026, name: "Other", tags: ["dance"] },
          ]),
        ),
    );
    const result = await bm.listBmMutantVehicles({ year: 2026, query: "ada", tag: "solar", limit: 1 });
    expect(result).toMatchObject({
      total: 1,
      nextOffset: null,
      items: [{ name: "Tortoise", tags: ["solar"], artist: "Ada" }],
    });
    expect(JSON.stringify(result)).not.toContain("private");
  });
  it("projects camp details and fetches the official UID endpoint without a year feed", async () => {
    const uid = "a1XVI000001vN7N2AU";
    request.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            uid,
            year: 2025,
            name: "Census",
            landmark: "pink signs",
            images: [],
            location: { frontage: "Esplanade" },
            contact_email: "private",
          }),
        ),
    );
    const result = await bm.getBmRecordByUid("camp", uid);
    expect(result).toMatchObject({
      record: { uid, year: 2025, landmark: "pink signs", location: { frontage: "Esplanade" } },
      dataStatus: { stale: false },
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][0]).toBe(`https://api.burningman.org/api/camp/${uid}`);
    expect(JSON.stringify(result)).not.toContain("private");
  });
  it("distinguishes not-found detail from an unavailable source", async () => {
    request.mockImplementation(async () => new Response("missing", { status: 404 }));
    await expect(bm.getBmRecordByUid("event", "not-found")).resolves.toMatchObject({
      record: null,
      dataStatus: { state: "not_found" },
    });
    request.mockImplementation(async () => new Response("private", { status: 500 }));
    await expect(bm.getBmRecordByUid("event", "different")).rejects.toThrow("unavailable");
  });
  it("handles nullable occurrence values during time filtering", async () => {
    request.mockImplementation(
      async (url) =>
        new Response(
          JSON.stringify(
            String(url).includes("/event?")
              ? [
                  {
                    uid: "unknown",
                    year: 2026,
                    title: "Unknown time",
                    event_type: { label: null, abbr: null },
                    occurrence_set: [{ start_time: null, end_time: null }],
                  },
                ]
              : [],
          ),
        ),
    );
    expect((await listBmEvents({ year: 2026, day: "2026-08-26" })).total).toBe(0);
    expect((await listBmEvents({ year: 2026 })).total).toBe(1);
  });
  it("accepts event type abbreviations and preserves host IDs", async () => {
    request.mockImplementation(
      async (url) =>
        new Response(
          JSON.stringify(
            String(url).includes("/event?") ? [{ ...events[0], event_type: { label: "Class", abbr: "clas" } }] : [],
          ),
        ),
    );
    expect((await listBmEvents({ year: 2026, eventType: "clas" })).items[0]).toMatchObject({
      hostedByCamp: "c1",
      locatedAtArt: null,
    });
  });
  it("does not request unsupported resources in historical statistics", async () => {
    request.mockImplementation(async (url) => {
      expect(String(url)).toContain("/event?year=2012");
      return new Response(JSON.stringify([{ uid: "old", year: 2012, title: "Archive" }]));
    });
    const result = await bmPlayaStats(2012);
    expect(result.totals).toEqual({ events: 1, camps: null, art: null, mutantVehicles: null });
    expect(result.dataStatus).toMatchObject({
      camps: { state: "unsupported_year" },
      mutantVehicles: { state: "unsupported_year" },
    });
  });
});

it("preserves event statistics when an optional resource fails without inventing zero totals", async () => {
  request.mockImplementation(async (url) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/mv")) return new Response("unavailable", { status: 503 });
    return new Response(
      JSON.stringify(
        path.endsWith("/event")
          ? events
          : path.endsWith("/camp")
            ? [{ uid: "c1", year: 2026, name: "Waffles" }]
            : [{ uid: "a1", year: 2026, name: "Temple" }],
      ),
    );
  });
  const result = await bmPlayaStats(2026);
  expect(result.totals).toEqual({ events: 2, camps: 1, art: 1, mutantVehicles: null });
  expect(result.dataStatus).toMatchObject({ mutantVehicles: { state: "unavailable" }, events: { state: "ok" } });
  expect(result.availability.warnings?.join(" ")).toContain("Mutant vehicle totals unavailable");
  __resetPlayaCaches();
  request.mockImplementation(async () => new Response("unavailable", { status: 503 }));
  await expect(bmPlayaStats(2026)).rejects.toThrow("unavailable");
});
