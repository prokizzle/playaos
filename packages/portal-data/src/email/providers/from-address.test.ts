import addressparser from "nodemailer/lib/addressparser";
import { describe, expect, it } from "vitest";

import { formatFromAddress } from "./from-address";

describe("formatFromAddress", () => {
  it("sends a name made only of atoms as it is", () => {
    expect(formatFromAddress("BRC Pickleball Club", "hi@camp.org")).toBe("BRC Pickleball Club <hi@camp.org>");
  });

  it.each(["Camp (Oasis)", "Smith, Jo", "St. Louis Camp", 'The "Best" Camp', "Back\\slash Camp"])(
    "quotes %s so a mail parser keeps the whole name",
    (name) => {
      const header = formatFromAddress(name, "hi@camp.org");

      expect(header.startsWith('"')).toBe(true);
      expect(addressparser(header)).toEqual([{ name, address: "hi@camp.org" }]);
    },
  );

  it("leaves a non-ASCII name for nodemailer or Resend to encode", () => {
    expect(formatFromAddress("Café Oasis", "hi@camp.org")).toBe('"Café Oasis" <hi@camp.org>');
  });

  it("RFC 2047-encodes a non-ASCII name for SES, in words of at most 75 characters", () => {
    const name = "Ça va, Camp Über Långt Namn — ein sehr langer Lagername für die Wüste";

    const header = formatFromAddress(name, "info@playaos.app", { encodeNonAscii: true });

    expect(header.endsWith(" <info@playaos.app>")).toBe(true);
    const words = header.slice(0, -" <info@playaos.app>".length).split(" ");
    expect(words.length).toBeGreaterThan(1);
    for (const word of words) {
      expect(word).toMatch(/^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
      expect(word.length).toBeLessThanOrEqual(75);
    }
    const decoded = words.map((word) => Buffer.from(word.slice("=?UTF-8?B?".length, -2), "base64").toString("utf8"));
    expect(decoded.join("")).toBe(name);
  });

  it("does not encode an ASCII name for SES", () => {
    expect(formatFromAddress("Camp (Oasis)", "info@playaos.app", { encodeNonAscii: true })).toBe(
      '"Camp (Oasis)" <info@playaos.app>',
    );
  });
});
