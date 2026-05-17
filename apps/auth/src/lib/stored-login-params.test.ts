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
    expect(parseStoredLoginParams(JSON.stringify({ slug: "", mode: "session" }))).toBeNull();
    expect(parseStoredLoginParams(JSON.stringify({ slug: "x", mode: "bad" }))).toBeNull();
    expect(parseStoredLoginParams("{")).toBeNull();
  });

  it("accepts empty string inputs as absent", () => {
    expect(parseStoredLoginParams("")).toBeNull();
    expect(parseStoredLoginParams(null)).toBeNull();
  });
});
