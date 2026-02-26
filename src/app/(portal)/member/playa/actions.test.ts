import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  unstable_cache: (fn: (...args: unknown[]) => unknown) => fn,
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
  logWarning: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(),
}));

import { logError, logWarning } from "@/lib/errors/logger";

import { getPlayaEvents } from "./actions";

declare const global: typeof globalThis & {
  fetch: ReturnType<typeof vi.fn>;
};

describe("getPlayaEvents / Burning Man API logging", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn();
    process.env.BURNING_MAN_API_KEY = "test-key";
  });

  it("logs a warning (not an error) when the Burning Man API returns 401 Unauthorized", async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
    });

    const events = await getPlayaEvents();

    expect(events).toEqual([]);
    expect(logWarning).toHaveBeenCalledWith(
      "Burning Man API error: 401 Unauthorized",
      expect.objectContaining({
        action: "fetchFromBurningManAPI",
        extra: { status: 401, statusText: "Unauthorized" },
      }),
    );
    expect(logError).not.toHaveBeenCalled();
  });

  it("logs an error when the Burning Man API returns a 500-level response", async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
    });

    const events = await getPlayaEvents();

    expect(events).toEqual([]);
    expect(logError).toHaveBeenCalledWith(
      "Burning Man API error: 500 Internal Server Error",
      expect.objectContaining({
        action: "fetchFromBurningManAPI",
        extra: { status: 500, statusText: "Internal Server Error" },
      }),
    );
    expect(logWarning).not.toHaveBeenCalled();
  });
});
