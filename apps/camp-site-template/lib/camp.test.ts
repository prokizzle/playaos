import { ApiClientError, createClient, type EventSummary, type OrgConfig } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CONFIGURED_ENV, fakeClient } from "@/test/fake-client";

import { chooseEvent, fallbackProfile, getCampProfile, listImportantDates, listPublishedEvents } from "./camp";

vi.mock("@playaos/api-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@playaos/api-client")>()),
  createClient: vi.fn(),
}));

const event = (id: string, startDate: string | null, endDate: string | null = startDate): EventSummary => ({
  id,
  name: `Event ${id}`,
  status: "published",
  startDate,
  endDate,
  timezone: null,
});

let fake: ReturnType<typeof fakeClient>;
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  fake = fakeClient();
  vi.mocked(createClient).mockReset().mockReturnValue(fake.asClient());
});

describe("getCampProfile", () => {
  it("does not call PlayaOS when the API key is missing", async () => {
    expect(await getCampProfile({})).toEqual({ status: "unconfigured", missing: ["PLAYAOS_API_KEY"] });
    expect(createClient).not.toHaveBeenCalled();
  });

  it("maps the org into a profile, with the client built from the environment", async () => {
    fake.client.org.get.mockResolvedValue({
      id: "org-1",
      name: "Camp Lantern",
      slug: "camp-lantern",
      tagline: "Light for the night",
      logoUrl: null,
    } as OrgConfig);
    expect(await getCampProfile(CONFIGURED_ENV)).toEqual({
      status: "ok",
      data: {
        id: "org-1",
        name: "Camp Lantern",
        slug: "camp-lantern",
        tagline: "Light for the night",
        description: null,
        logoUrl: null,
      },
    });
    expect(createClient).toHaveBeenCalledWith({ baseUrl: "https://api.example.test", apiKey: "pk_live_test" });
  });

  it("reports an API failure as unavailable, not as an empty profile", async () => {
    fake.client.org.get.mockRejectedValue(new ApiClientError(401, "UNAUTHORIZED", "bad key"));
    expect(await getCampProfile(CONFIGURED_ENV)).toEqual({
      status: "unavailable",
      message: "PlayaOS refused this site's credentials.",
    });
  });

  it("falls back to the configured branding", () => {
    expect(fallbackProfile({ NEXT_PUBLIC_CAMP_NAME: "Camp Lantern" })).toMatchObject({
      id: null,
      name: "Camp Lantern",
    });
  });
});

describe("listPublishedEvents", () => {
  it("asks for published events and sorts undated ones last", async () => {
    fake.client.events.list.mockResolvedValue([event("c", null), event("b", "2031-08-24"), event("a", "2031-06-01")]);
    const result = await listPublishedEvents(CONFIGURED_ENV);
    expect(fake.client.events.list).toHaveBeenCalledWith({ status: "published" });
    expect(result.status === "ok" && result.data.map((e) => e.id)).toEqual(["a", "b", "c"]);
  });

  it("reports a network failure as unavailable", async () => {
    fake.client.events.list.mockRejectedValue(new TypeError("fetch failed"));
    expect(await listPublishedEvents(CONFIGURED_ENV)).toEqual({
      status: "unavailable",
      message: "PlayaOS could not be reached. Try again shortly.",
    });
  });
});

describe("listImportantDates", () => {
  it("scopes the read to the event and sorts by date", async () => {
    fake.client.importantDates.list.mockResolvedValue([
      { id: "2", title: "Burn", date: "2031-09-01" },
      { id: "1", title: "Build", date: "2031-08-20" },
    ]);
    const result = await listImportantDates("event-1", CONFIGURED_ENV);
    expect(fake.client.importantDates.list).toHaveBeenCalledWith({ eventId: "event-1" });
    expect(result.status === "ok" && result.data.map((d) => d.id)).toEqual(["1", "2"]);
  });
});

describe("chooseEvent", () => {
  const events = [event("past", "2030-08-24", "2030-09-01"), event("next", "2031-08-24", "2031-09-01")];

  it("honours a published requested event", () => {
    expect(chooseEvent(events, "past", "2031-01-01")?.id).toBe("past");
  });

  it("ignores an unknown request and picks the next event that has not ended", () => {
    expect(chooseEvent(events, "nope", "2031-01-01")?.id).toBe("next");
    expect(chooseEvent(events, null, "2031-08-30")?.id).toBe("next");
  });

  it("falls back to the most recent event, or null with none", () => {
    expect(chooseEvent(events, null, "2032-01-01")?.id).toBe("next");
    expect(chooseEvent([], null)).toBeNull();
  });
});
