import { describe, expect, it } from "vitest";

import { applySessionNoStore, createSupabaseCacheHeaders, SESSION_NO_STORE_HEADERS } from "./supabase-cache-headers";

const LIBRARY_HEADERS = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
};

const response = () => new Response(null, { headers: { "Cache-Control": "public, max-age=0, must-revalidate" } });

describe("createSupabaseCacheHeaders", () => {
  it("leaves a response alone until setAll handed over headers", () => {
    const cache = createSupabaseCacheHeaders();
    expect(cache.applyTo(response()).headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
  });

  it("applies the recorded library headers to every later response", () => {
    const cache = createSupabaseCacheHeaders();
    cache.record(LIBRARY_HEADERS);
    // The library sends them on the first write only; a later empty write must not clear them.
    cache.record({});
    for (const res of [cache.applyTo(response()), cache.applyTo(response())]) {
      expect(Object.fromEntries(res.headers)).toMatchObject({
        "cache-control": LIBRARY_HEADERS["Cache-Control"],
        expires: "0",
        pragma: "no-cache",
      });
    }
  });

  it("ignores a missing headers argument", () => {
    const cache = createSupabaseCacheHeaders();
    cache.record(undefined);
    expect(cache.applyTo(response()).headers.get("Pragma")).toBeNull();
  });
});

describe("applySessionNoStore", () => {
  it("marks the response private and no-store", () => {
    const res = applySessionNoStore(response());
    expect(res.headers.get("Cache-Control")).toBe(SESSION_NO_STORE_HEADERS["Cache-Control"]);
    expect(res.headers.get("Cache-Control")).toMatch(/^private, .*no-store/);
    expect(res.headers.get("Expires")).toBe("0");
    expect(res.headers.get("Pragma")).toBe("no-cache");
  });
});
