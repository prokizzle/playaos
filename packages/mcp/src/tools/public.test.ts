import { McpServer } from "@modelcontextprotocol/server";
import { BurningManApiError } from "@playa-os/shared/playa";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { events, art, camps, stats, directory, listings, vehicles, record } = vi.hoisted(() => ({
  vehicles: vi.fn(),
  record: vi.fn(),
  events: vi.fn(),
  art: vi.fn(),
  camps: vi.fn(),
  stats: vi.fn(),
  directory: vi.fn(),
  listings: vi.fn(),
}));
vi.mock("./burning-man.js", () => ({
  describeAvailability: () => "Fetched official data at test-time",
  listBmEvents: events,
  listBmArt: art,
  listBmCamps: camps,
  bmPlayaStats: stats,
  listBmMutantVehicles: vehicles,
  getBmRecordByUid: record,
}));
vi.mock("@playa-os/db", () => ({
  SHELTER_TYPES: ["rv", "tent"],
  getPackingTemplate: vi.fn().mockResolvedValue([]),
  listPublicCamps: directory,
  listPublicListings: listings,
}));

import { registerPublicTools } from "./public";

interface ToolResult {
  content: Array<{ text: string }>;
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
}
function tools() {
  const server = new McpServer({ name: "test", version: "0.0.0" });
  registerPublicTools(server);
  return (
    server as unknown as {
      _registeredTools: Record<string, { handler: (args: Record<string, unknown>) => Promise<ToolResult> }>;
    }
  )._registeredTools;
}
afterEach(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  vi.setSystemTime(new Date("2026-08-30T00:00:00Z"));
  vi.clearAllMocks();
  for (const mock of [events, art, camps, vehicles])
    mock.mockResolvedValue({ items: [], total: 0, availability: { state: "ok" } });
  directory.mockResolvedValue([]);
  listings.mockResolvedValue([]);
});
it("retains discovery and operational public tools while retiring embedding similarity", () => {
  const registered = tools();
  for (const name of [
    "playaos_list_events",
    "playaos_list_art",
    "playaos_list_bm_camps",
    "playaos_playa_stats",
    "playaos_get_packing_template",
    "playaos_list_camp_directory",
    "playaos_search_listings",
    "search",
    "fetch",
  ])
    expect(registered[name]).toBeDefined();
  expect(registered.playaos_similar_camps).toBeUndefined();
  expect(registered.playaos_similar_events).toBeUndefined();
});
it("forwards event filters and caps list responses", async () => {
  const result = await tools().playaos_list_events.handler({
    query: "sunrise",
    year: 2025,
    day: "2025-08-25",
    eventType: "Class",
    startHourFrom: 22,
    startHourTo: 2,
    limit: 10,
  });
  expect(events).toHaveBeenCalledWith(
    expect.objectContaining({
      year: 2025,
      query: "sunrise",
      limit: 10,
      day: "2025-08-25",
      startHourFrom: 22,
      startHourTo: 2,
    }),
  );
  expect(JSON.parse(result.content[0].text).note).toContain("Fetched official");
});
it("keeps accepting-campers filters", async () => {
  await tools().playaos_list_bm_camps.handler({ accepting_campers: true });
  expect(camps).toHaveBeenCalledWith(expect.objectContaining({ acceptingCampersOnly: true, year: 2026 }));
});
it("returns tool errors on upstream failure instead of an empty success", async () => {
  events.mockRejectedValue(new BurningManApiError("Burning Man API unavailable (503)"));
  const response = await tools().playaos_list_events.handler({});
  expect(response.isError).toBe(true);
  expect(response.content[0].text).toContain("Burning Man API unavailable (503)");
});
it("retains directory and marketplace independently", async () => {
  await tools().playaos_list_camp_directory.handler({ query: "waffles" });
  await tools().playaos_search_listings.handler({ category: "bikes" });
  expect(directory).toHaveBeenCalledWith({ query: "waffles", communitySlug: undefined });
  expect(listings).toHaveBeenCalledWith(expect.objectContaining({ category: "bikes" }));
});

it("registers vehicle and typed detail tools as account-required external reads", () => {
  for (const name of [
    "playaos_list_mutant_vehicles",
    "playaos_get_bm_resource",
    "playaos_list_events",
    "playaos_list_art",
    "search",
    "fetch",
  ]) {
    expect(tools()[name]).toBeDefined();
    expect(tools()[name]).toMatchObject({
      annotations: { readOnlyHint: true, openWorldHint: true },
      _meta: { securitySchemes: expect.any(Array) },
    });
  }
});
it("forwards art filters and pagination while returning structured freshness", async () => {
  art.mockResolvedValue({
    items: [{ uid: "a" }],
    total: 60,
    nextOffset: 10,
    availability: { state: "ok", stale: false },
  });
  const result = await tools().playaos_list_art.handler({
    category: "Open Playa",
    program: "Honorarium",
    needsVolunteers: true,
    guidedTours: true,
    selfGuidedTourMap: true,
    offset: 5,
    limit: 5,
  });
  expect(art).toHaveBeenCalledWith(
    expect.objectContaining({
      offset: 5,
      limit: 5,
      category: "Open Playa",
      program: "Honorarium",
      needsVolunteers: true,
      guidedTours: true,
      selfGuidedTourMap: true,
    }),
  );
  expect(JSON.parse(result.content[0].text)).toMatchObject({
    total: 60,
    nextOffset: 10,
    dataStatus: { state: "ok", stale: false },
  });
});
it("forwards vehicle filtering and detailed identity", async () => {
  await tools().playaos_list_mutant_vehicles.handler({
    year: 2026,
    query: "tortoise",
    tag: "solar",
    offset: 50,
    limit: 10,
  });
  expect(vehicles).toHaveBeenCalledWith(
    expect.objectContaining({ year: 2026, query: "tortoise", tag: "solar", offset: 50, limit: 10 }),
  );
  record.mockResolvedValue({ record: { name: "Census" }, dataStatus: { state: "ok" } });
  const result = await tools().playaos_get_bm_resource.handler({ resource: "camp", uid: "a1XVI000001vN7N2AU" });
  expect(record).toHaveBeenCalledWith("camp", "a1XVI000001vN7N2AU");
  expect(JSON.parse(result.content[0].text)).toMatchObject({
    resource: "camp",
    record: { name: "Census" },
    dataStatus: { state: "ok" },
  });
});
