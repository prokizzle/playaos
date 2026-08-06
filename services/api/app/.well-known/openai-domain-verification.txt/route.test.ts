import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { GET } from "./route";

/**
 * The route exists to be fetched once, by OpenAI, during directory review — so a mistake here
 * surfaces as a rejected submission with no other symptom. These pin the two behaviours that
 * matter: the token comes from env, and an unset token is a 404 rather than a 200 with junk.
 */

const KEY = "OPENAI_DOMAIN_VERIFICATION_TOKEN";
let saved: string | undefined;

beforeEach(() => {
  saved = process.env[KEY];
  delete process.env[KEY];
});

afterEach(() => {
  if (saved === undefined) delete process.env[KEY];
  else process.env[KEY] = saved;
});

describe("/.well-known/openai-domain-verification.txt", () => {
  it("serves the configured token as plain text", async () => {
    process.env[KEY] = "openai-domain-verification=abc123";

    const res = GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/plain");
    expect(await res.text()).toBe("openai-domain-verification=abc123");
  });

  it("trims surrounding whitespace", async () => {
    // A value pasted into the Vercel dashboard picks up a trailing newline easily, and the
    // verifier compares the body exactly.
    process.env[KEY] = "  token-with-spaces\n";
    expect(await GET().text()).toBe("token-with-spaces");
  });

  it("404s when the token is unset", async () => {
    const res = GET();
    // Not a 200 with an empty body: that tells OpenAI the path exists and the token is wrong,
    // which is harder to diagnose than the path simply not being there.
    expect(res.status).toBe(404);
    expect(await res.text()).not.toBe("");
  });

  it("404s when the token is only whitespace", async () => {
    process.env[KEY] = "   ";
    expect(GET().status).toBe(404);
  });

  it("forbids caching so a rotated token takes effect immediately", async () => {
    process.env[KEY] = "tok";
    expect(GET().headers.get("Cache-Control")).toBe("no-store");
  });
});
