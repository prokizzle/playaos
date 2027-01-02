import { __resetPlayaCaches } from "@playa-os/shared/playa";
import { registerPublicTools } from "@playaos/mcp";
import { createMcpHandler } from "mcp-handler";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { publicCamps, publicListings } = vi.hoisted(() => ({ publicCamps: vi.fn(), publicListings: vi.fn() }));
vi.mock("@playa-os/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playa-os/db")>()),
  listPublicCamps: publicCamps,
  listPublicListings: publicListings,
}));

// Exercise the real transport, tool validation and API reader. Only upstream HTTP is mocked;
// account authorization is covered separately by route.test.ts and mcp-oauth-auth tests.
const handler = createMcpHandler(registerPublicTools);
const upstream = vi.fn<typeof fetch>();
beforeEach(() => {
  __resetPlayaCaches();
  upstream.mockReset();
  vi.stubEnv("BURNING_MAN_API_KEY", "test-only");
  vi.stubGlobal("fetch", upstream);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
async function call(name: string, args: Record<string, unknown>) {
  const response = await handler(
    new Request("https://api.playaos.app/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }),
  );
  expect(response.status).toBe(200);
  const line = (await response.text()).split("\n").find((line) => line.startsWith("data: "));
  if (!line) throw new Error("No SSE response");
  return JSON.parse(line.slice(6)) as {
    result?: { content: Array<{ text: string }>; isError?: boolean };
    error?: unknown;
  };
}
it.each(["event", "art", "camp", "mv"])(
  "round-trips a %s detail over the MCP wire with public projection",
  async (resource) => {
    const uid = resource === "event" ? "event-uid-2026" : "a2IVI0000008m7V2AQ";
    upstream.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            uid,
            year: 2026,
            name: "Name",
            title: "Title",
            contact_email: "private",
            contact: "private",
            tags: ["solar"],
          }),
        ),
    );
    const envelope = await call("playaos_get_bm_resource", { resource, uid });
    expect(envelope.error).toBeUndefined();
    expect(envelope.result?.isError).not.toBe(true);
    const result = JSON.parse(envelope.result?.content[0].text ?? "{}");
    expect(result).toMatchObject({ resource, record: { uid, year: 2026 }, dataStatus: { state: "ok", stale: false } });
    expect(JSON.stringify(result)).not.toContain("private");
    await call("playaos_get_bm_resource", { resource, uid });
    expect(upstream).toHaveBeenCalledTimes(1);
  },
);
it.each([
  ["playaos_list_mutant_vehicles", { year: 2025 }],
  ["playaos_list_art", { limit: 51 }],
  ["playaos_list_bm_camps", { offset: -1 }],
  ["playaos_list_events", { day: "2026-02-30" }],
  ["playaos_get_bm_resource", { resource: "unknown", uid: "valid" }],
  ["playaos_get_bm_resource", { resource: "event", uid: "../camp" }],
] as const)("rejects invalid input to %s before upstream I/O", async (name, args) => {
  const envelope = await call(name, args);
  expect(envelope.error || envelope.result?.isError).toBeTruthy();
  expect(upstream).not.toHaveBeenCalled();
});

describe("an omitted year before Burning Man publishes the current one", () => {
  const record = (resource: string, year: number) => ({
    uid: resource === "event" ? "event-uid" : `${resource.slice(0, 3).padEnd(3, "x")}VI0000008m7V2AQ`,
    year,
    name: `${resource} name`,
    title: "Event title",
    tags: [],
  });
  /** `published` holds the newest published year per resource; later years answer 404. */
  function publish(published: Record<string, number>) {
    let inFlight = 0;
    const peak = { value: 0 };
    upstream.mockImplementation(async (input) => {
      const url = new URL(String(input));
      const resource = url.pathname.split("/").at(-1) ?? "";
      const year = Number(url.searchParams.get("year"));
      peak.value = Math.max(peak.value, ++inFlight);
      // Finish in a different order per resource, so one slow source overlaps the next year's reads.
      await new Promise((resolve) => setTimeout(resolve, resource === "mv" ? 20 : 2));
      inFlight--;
      return year > published[resource]
        ? new Response("missing", { status: 404 })
        : new Response(JSON.stringify([record(resource, year)]));
    });
    return peak;
  }
  /** An outage of one source, on top of `publish`. */
  function failVehicles() {
    const respond = upstream.getMockImplementation();
    upstream.mockImplementation(async (input, init) =>
      String(input).includes("/mv?") || !respond ? new Response("no", { status: 503 }) : respond(input, init),
    );
  }
  const json = async (name: string, args: Record<string, unknown> = {}) => {
    const envelope = await call(name, args);
    expect(envelope.result?.isError, envelope.result?.content[0].text).not.toBe(true);
    return JSON.parse(envelope.result?.content[0].text ?? "{}");
  };
  const requests = () =>
    upstream.mock.calls.map(([url]) => String(url).replace("https://api.burningman.org/api/", "")).sort();
  const all = (year: number) => ({ event: year, art: year, camp: year, mv: year });

  beforeEach(() => {
    vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
    publicCamps.mockResolvedValue([]);
    publicListings.mockResolvedValue([]);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(["playaos_list_events", "playaos_list_art", "playaos_list_bm_camps", "playaos_list_mutant_vehicles"])(
    "%s returns and reports the previous year",
    async (name) => {
      publish(all(2026));
      expect(await json(name)).toMatchObject({ year: 2026, total: 1, dataStatus: { state: "ok" } });
      const cold = upstream.mock.calls.length;
      expect(await json(name)).toMatchObject({ year: 2026 });
      expect(upstream).toHaveBeenCalledTimes(cold);
    },
  );

  it("still fails for an explicit unpublished year", async () => {
    publish(all(2026));
    const envelope = await call("playaos_list_events", { year: 2027 });
    expect(envelope.result?.isError).toBe(true);
    expect(envelope.result?.content[0].text).toContain("unavailable (404)");
    expect(requests()).toEqual(["art?year=2027", "camp?year=2027", "event?year=2027"]);
  });

  it("still fails during an outage", async () => {
    upstream.mockImplementation(async () => new Response("no", { status: 503 }));
    const envelope = await call("playaos_list_art", {});
    expect(envelope.result?.isError).toBe(true);
    expect(envelope.result?.content[0].text).toContain("unavailable (503)");
    expect(requests()).toEqual(["art?year=2027"]);
  });

  it("treats the year in `day` as explicit", async () => {
    publish(all(2026));
    const envelope = await call("playaos_list_events", { day: "2027-08-30" });
    expect(envelope.result?.isError).toBe(true);
    expect(envelope.result?.content[0].text).toContain("unavailable (404)");
    expect(requests()).toEqual(["art?year=2027", "camp?year=2027", "event?year=2027"]);

    upstream.mockClear();
    publish(all(2027));
    expect(await json("playaos_list_events", { day: "2026-08-31" })).toMatchObject({ year: 2026 });
    expect(requests()).toEqual(["art?year=2026", "camp?year=2026", "event?year=2026"]);
  });

  it("separates unpublished from unavailable statistics when events are published first", async () => {
    publish({ event: 2027, art: 2026, camp: 2026, mv: 2026 });
    failVehicles();
    const stats = await json("playaos_playa_stats");
    expect(stats).toMatchObject({
      year: 2027,
      totals: { events: 1, camps: null, art: null, mutantVehicles: null },
      dataStatus: {
        camps: { state: "not_published" },
        art: { state: "not_published" },
        mutantVehicles: { state: "unavailable" },
      },
    });
    expect(stats.note).toContain("Camp totals not published for 2027");
    expect(stats.note).toContain("Mutant vehicle totals unavailable");
  });

  it("computes statistics for one year, chosen by events, within the in-flight limit", async () => {
    const peak = publish({ event: 2026, art: 2027, camp: 2026, mv: 2026 });
    expect(await json("playaos_playa_stats")).toMatchObject({
      year: 2026,
      totals: { events: 1, camps: 1, art: 1, mutantVehicles: 1 },
    });
    expect(peak.value).toBeLessThanOrEqual(6);
    expect(upstream).toHaveBeenCalledTimes(8);
  });

  it("searches each source in its own latest year and reports it", async () => {
    const peak = publish({ event: 2026, art: 2027, camp: 2026, mv: 2026 });
    const { results, dataStatus } = await json("search", { query: "" });
    expect(results.map((hit: { id: string }) => hit.id.split(":").slice(0, 2).join(":"))).toEqual([
      "event:2026",
      "art:2027",
      "bm-camp:2026",
      "mv:2026",
    ]);
    expect(dataStatus).toMatchObject({
      events: { state: "ok", year: 2026 },
      art: { state: "ok", year: 2027 },
      bmCamps: { state: "ok", year: 2026 },
      mutantVehicles: { state: "ok", year: 2026 },
    });
    expect(peak.value).toBeLessThanOrEqual(6);
    const cold = upstream.mock.calls.length;
    await json("search", { query: "title" });
    expect(upstream).toHaveBeenCalledTimes(cold);
  });

  it("marks only the source with an outage unavailable, without moving its year", async () => {
    publish(all(2026));
    failVehicles();
    const { dataStatus } = await json("search", { query: "" });
    expect(dataStatus).toMatchObject({
      events: { state: "ok", year: 2026 },
      art: { state: "ok", year: 2026 },
      bmCamps: { state: "ok", year: 2026 },
      mutantVehicles: { state: "unavailable" },
    });
    expect(requests().filter((request) => request.startsWith("mv"))).toEqual(["mv?year=2027"]);
  });

  it.each(["event", "art"])("resolves an %s id without a year in the default year", async (resource) => {
    publish(all(2026));
    const { uid } = record(resource, 2026);
    expect(await json("fetch", { id: `${resource}:${uid}` })).toMatchObject({ metadata: { year: 2026 } });
  });

  it.each([
    ["bm-camp", "camp"],
    ["mv", "mv"],
  ])("resolves a %s id without a year in the record's own year", async (type, resource) => {
    upstream.mockImplementation(async () => new Response(JSON.stringify(record(resource, 2026))));
    const { uid } = record(resource, 2026);
    expect(await json("fetch", { id: `${type}:${uid}` })).toMatchObject({ metadata: { year: 2026 } });
    const mismatch = await call("fetch", { id: `${type}:2027:${uid}` });
    expect(mismatch.result?.isError).toBe(true);
  });
});
