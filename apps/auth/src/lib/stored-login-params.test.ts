import { describe, expect, it } from "vitest";

import { parseStoredLoginParams } from "./stored-login-params";

describe("parseStoredLoginParams", () => {
  it("parses valid session payload", () => {
    expect(
      parseStoredLoginParams(
        JSON.stringify({
          slug: "camp-a",
          mode: "session",
          returnTo: "/profile",
          state: null,
          codeChallenge: null,
          clientId: null,
        }),
      ),
    ).toEqual({
      slug: "camp-a",
      mode: "session",
      returnTo: "/profile",
      state: null,
      codeChallenge: null,
      clientId: null,
    });
  });

  it("parses exchange payload", () => {
    const row = JSON.stringify({
      slug: "camp-a",
      mode: "exchange",
      returnTo: "https://app.example/cb",
      state: "abc",
      codeChallenge: "cc",
      clientId: "client",
    });
    expect(parseStoredLoginParams(row)).toMatchObject({
      mode: "exchange",
      slug: "camp-a",
      returnTo: "https://app.example/cb",
    });
  });

  it("returns null when shape is invalid", () => {
    // Regression guard: empty-string slug must remain rejected even though
    // null is now an accepted value (neutral platform flow).
    expect(parseStoredLoginParams(JSON.stringify({ slug: "", mode: "session" }))).toBeNull();
    expect(parseStoredLoginParams(JSON.stringify({ slug: "x", mode: "bad" }))).toBeNull();
    expect(parseStoredLoginParams("{")).toBeNull();
  });

  it("accepts slug: null for the neutral platform flow", () => {
    expect(
      parseStoredLoginParams(
        JSON.stringify({
          slug: null,
          mode: "session",
          returnTo: null,
          state: null,
          codeChallenge: null,
          clientId: null,
        }),
      ),
    ).toEqual({
      slug: null,
      mode: "session",
      returnTo: null,
      state: null,
      codeChallenge: null,
      clientId: null,
    });
  });

  it("accepts empty string inputs as absent", () => {
    expect(parseStoredLoginParams("")).toBeNull();
    expect(parseStoredLoginParams(null)).toBeNull();
  });

  it("rejects slugs that are not lowercase alphanumeric + hyphen", () => {
    // Slug is interpolated into redirect URLs — anything outside [a-z0-9-]
    // could inject path segments or other URL fragments.
    const base = { mode: "session", returnTo: null, state: null, codeChallenge: null, clientId: null };
    expect(parseStoredLoginParams(JSON.stringify({ ...base, slug: "Camp1" }))).toBeNull();
    expect(parseStoredLoginParams(JSON.stringify({ ...base, slug: "camp/evil" }))).toBeNull();
    expect(parseStoredLoginParams(JSON.stringify({ ...base, slug: "camp 1" }))).toBeNull();
  });

  it("rejects exchange mode with a null slug", () => {
    // Exchange mode is camp-scoped — the OAuth public-client flow requires
    // a camp slug; null slug + exchange is incoherent.
    expect(
      parseStoredLoginParams(
        JSON.stringify({
          slug: null,
          mode: "exchange",
          returnTo: "https://app.example/cb",
          state: "abc",
          codeChallenge: "cc",
          clientId: "client",
        }),
      ),
    ).toBeNull();
  });
});
