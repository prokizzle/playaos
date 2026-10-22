import { McpServer } from "@modelcontextprotocol/server";
import { BurningManApiError } from "@playa-os/shared/playa";
import { beforeEach, expect, it, vi } from "vitest";

const { events, art, camps, stats, directory, listings } = vi.hoisted(() => ({
  events: vi.fn(),
  art: vi.fn(),
  camps: vi.fn(),
  stats: vi.fn(),
  directory: vi.fn(),
  listings: vi.fn(),
}));
vi.mock("./burning-man.js", () => ({
  currentBmYear: () => 2026,
  describeAvailability: () => "Fetched official data at test-time",
  listBmEvents: events,
  listBmArt: art,
  listBmCamps: camps,
  bmPlayaStats: stats,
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
beforeEach(() => {
  vi.clearAllMocks();
  for (const mock of [events, art, camps])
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
