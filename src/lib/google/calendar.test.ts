import { afterEach, describe, expect, it, vi } from "vitest";

import { createCalendar } from "./calendar";

describe("createCalendar", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("creates a calendar and returns id + summary", async () => {
    const mockResponse = { id: "cal-new-123@group.calendar.google.com", summary: "Waffles & House 2026" };
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify(mockResponse), { status: 200 }));

    const result = await createCalendar("fake-token", "Waffles & House 2026");

    expect(result).toEqual({ id: "cal-new-123@group.calendar.google.com", summary: "Waffles & House 2026" });
    expect(fetch).toHaveBeenCalledWith(
      "https://www.googleapis.com/calendar/v3/calendars",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer fake-token" }),
        body: JSON.stringify({ summary: "Waffles & House 2026" }),
      }),
    );
  });

  it("throws on API error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }));

    await expect(createCalendar("bad-token", "Test")).rejects.toThrow("Calendar creation failed");
  });
});
