import { describe, expect, it } from "vitest";

import { parseApplicationSocials } from "./parse-application-socials";

describe("parseApplicationSocials", () => {
  it("returns empty for blank input", () => {
    expect(parseApplicationSocials("")).toEqual([]);
    expect(parseApplicationSocials("   \n  ")).toEqual([]);
  });

  it("keeps unrecognized text as plain text", () => {
    expect(parseApplicationSocials("just hanging at the playa")).toEqual([
      { kind: "text", value: "just hanging at the playa" },
    ]);
  });

  it("parses full Instagram URLs into buttons", () => {
    const parts = parseApplicationSocials("https://instagram.com/sparkle");
    expect(parts).toEqual([
      {
        kind: "link",
        href: "https://instagram.com/sparkle",
        label: "@sparkle",
        platform: "instagram",
      },
    ]);
  });

  it("parses IG: username and IG: @username", () => {
    expect(parseApplicationSocials("IG: sparkle")).toEqual([
      {
        kind: "link",
        href: "https://instagram.com/sparkle",
        label: "@sparkle",
        platform: "instagram",
      },
    ]);
    expect(parseApplicationSocials("IG: @sparkle")).toEqual([
      {
        kind: "link",
        href: "https://instagram.com/sparkle",
        label: "@sparkle",
        platform: "instagram",
      },
    ]);
    expect(parseApplicationSocials("Instagram: wafflecamp")).toEqual([
      {
        kind: "link",
        href: "https://instagram.com/wafflecamp",
        label: "@wafflecamp",
        platform: "instagram",
      },
    ]);
  });

  it("treats bare @handles as Instagram", () => {
    expect(parseApplicationSocials("@nick")).toEqual([
      {
        kind: "link",
        href: "https://instagram.com/nick",
        label: "@nick",
        platform: "instagram",
      },
    ]);
  });

  it("parses mixed lines without dropping leftover text", () => {
    const parts = parseApplicationSocials("IG: sparkle\nalso on https://x.com/sparkle elsewhere");
    expect(parts).toEqual([
      {
        kind: "link",
        href: "https://instagram.com/sparkle",
        label: "@sparkle",
        platform: "instagram",
      },
      { kind: "text", value: "\nalso on " },
      {
        kind: "link",
        href: "https://x.com/sparkle",
        label: "@sparkle",
        platform: "twitter",
      },
      { kind: "text", value: " elsewhere" },
    ]);
  });

  it("maps known social hostnames", () => {
    expect(parseApplicationSocials("https://tiktok.com/@dance")[0]).toMatchObject({
      kind: "link",
      platform: "tiktok",
      href: "https://tiktok.com/@dance",
    });
    expect(parseApplicationSocials("https://www.linkedin.com/in/jane")[0]).toMatchObject({
      kind: "link",
      platform: "linkedin",
    });
    expect(parseApplicationSocials("https://facebook.com/camp")[0]).toMatchObject({
      kind: "link",
      platform: "facebook",
    });
  });

  it("keeps surrounding punctuation as text when trimming URL suffixes", () => {
    expect(parseApplicationSocials("(https://instagram.com/sparkle).")).toEqual([
      { kind: "text", value: "(" },
      {
        kind: "link",
        href: "https://instagram.com/sparkle",
        label: "@sparkle",
        platform: "instagram",
      },
      { kind: "text", value: ")." },
    ]);
  });

  it("does not treat email addresses as Instagram handles", () => {
    expect(parseApplicationSocials("reach me at user@gmail.com thanks")).toEqual([
      { kind: "text", value: "reach me at user@gmail.com thanks" },
    ]);
  });
});
