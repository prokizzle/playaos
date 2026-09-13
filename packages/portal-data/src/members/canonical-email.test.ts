import { describe, expect, it } from "vitest";

import { canonicalEmail, gmailLocalKey, isGmailAddress } from "./canonical-email";

describe("canonicalEmail", () => {
  // The confirmed WAFW-462 instance: a dotted variant must resolve to the real account.
  it("ignores dots in a Gmail local part", () => {
    expect(canonicalEmail("sam.sample23@gmail.com")).toBe(canonicalEmail("samsample23@gmail.com"));
  });

  it("folds googlemail.com into gmail.com", () => {
    expect(canonicalEmail("a.b.c@googlemail.com")).toBe("abc@gmail.com");
  });

  it("lowercases and trims", () => {
    expect(canonicalEmail("  A.B.C@Gmail.COM ")).toBe("abc@gmail.com");
  });

  // Deliberate divergence from the WAFW-462 proposal: plus-addressing is used for
  // separate test identities, so `+tag` must not collapse into the base address.
  it("keeps +tag significant on Gmail", () => {
    expect(canonicalEmail("name+test@gmail.com")).toBe("name+test@gmail.com");
    expect(canonicalEmail("name+test@gmail.com")).not.toBe(canonicalEmail("name@gmail.com"));
  });

  it("strips dots but still keeps +tag", () => {
    expect(canonicalEmail("na.me+te.st@gmail.com")).toBe("name+test@gmail.com");
  });

  // Dots are significant at most providers; conflating them would merge real people.
  it("leaves dots significant on non-Gmail domains", () => {
    expect(canonicalEmail("a.b@example.com")).toBe("a.b@example.com");
    expect(canonicalEmail("a.b@example.com")).not.toBe(canonicalEmail("ab@example.com"));
  });

  it("does not treat a lookalike domain as Gmail", () => {
    expect(canonicalEmail("a.b@gmail.com.evil.test")).toBe("a.b@gmail.com.evil.test");
    expect(canonicalEmail("a.b@notgmail.com")).toBe("a.b@notgmail.com");
  });

  it("returns a malformed address lowercased rather than throwing", () => {
    expect(canonicalEmail("No-At-Sign")).toBe("no-at-sign");
    expect(canonicalEmail("@gmail.com")).toBe("@gmail.com");
    expect(canonicalEmail("trailing@")).toBe("trailing@");
  });
});

describe("gmailLocalKey", () => {
  it("returns the dot-free local part for Gmail, keeping +tag", () => {
    expect(gmailLocalKey("A.B+x@GoogleMail.com")).toBe("ab+x");
  });

  it("returns null for other domains", () => {
    expect(gmailLocalKey("a.b@example.com")).toBeNull();
  });

  // Splitting on the FIRST @ keeps this in step with Postgres split_part(email, '@', 1).
  it("splits on the first @, matching split_part", () => {
    expect(gmailLocalKey("a.b@c@gmail.com")).toBeNull();
  });
});

describe("isGmailAddress", () => {
  it("recognises gmail.com and googlemail.com only", () => {
    expect(isGmailAddress("x@gmail.com")).toBe(true);
    expect(isGmailAddress("x@googlemail.com")).toBe(true);
    expect(isGmailAddress("x@example.com")).toBe(false);
    expect(isGmailAddress("not-an-email")).toBe(false);
  });
});
