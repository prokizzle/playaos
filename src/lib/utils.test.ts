import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { cn, formatCurrency, getInitials } from "./utils";

describe("cn", () => {
  it("merges class names", () => {
    expect(cn("foo", "bar")).toBe("foo bar");
  });

  it("handles conditional classes", () => {
    const condition = false;
    expect(cn("base", condition && "hidden", "visible")).toBe("base visible");
  });

  it("deduplicates tailwind classes", () => {
    expect(cn("p-4", "p-8")).toBe("p-8");
  });
});

describe("getInitials", () => {
  it("returns initials from full name", () => {
    expect(getInitials("John Doe")).toBe("JD");
  });

  it("returns single initial for one word", () => {
    expect(getInitials("Alice")).toBe("A");
  });

  it("handles multiple words", () => {
    expect(getInitials("John Michael Doe")).toBe("JMD");
  });

  it('returns "?" for empty string', () => {
    expect(getInitials("")).toBe("?");
  });

  it('returns "?" for whitespace-only string', () => {
    expect(getInitials("   ")).toBe("?");
  });

  it("uppercases initials", () => {
    expect(getInitials("john doe")).toBe("JD");
  });

  it("handles extra whitespace between words", () => {
    expect(getInitials("  John   Doe  ")).toBe("JD");
  });
});

describe("formatCurrency", () => {
  it("formats USD by default", () => {
    expect(formatCurrency(100)).toBe("$100.00");
  });

  it("formats with no decimals", () => {
    expect(formatCurrency(100, { noDecimals: true })).toBe("$100");
  });

  it("formats custom currency", () => {
    const result = formatCurrency(50, { currency: "EUR", locale: "en-US" });
    expect(result).toContain("50");
  });

  it("formats fractional amounts", () => {
    expect(formatCurrency(9.99)).toBe("$9.99");
  });

  it("formats with custom fraction digits", () => {
    expect(formatCurrency(100.5, { minimumFractionDigits: 0, maximumFractionDigits: 0 })).toBe("$101");
  });

  it("formats zero", () => {
    expect(formatCurrency(0)).toBe("$0.00");
  });
});

describe("Property-based tests", () => {
  describe("getInitials", () => {
    it("always returns a string", () => {
      fc.assert(
        fc.property(fc.string(), (s) => {
          expect(typeof getInitials(s)).toBe("string");
        }),
      );
    });

    it("result is always uppercase for non-empty trimmed strings", () => {
      fc.assert(
        fc.property(fc.string({ minLength: 1 }), (s) => {
          fc.pre(s.trim().length > 0);
          const result = getInitials(s);
          expect(result).toBe(result.toUpperCase());
        }),
      );
    });

    it("result length equals number of words for multi-word alpha strings", () => {
      fc.assert(
        fc.property(
          fc
            .array(fc.stringMatching(/^[a-zA-Z]{1,10}$/), { minLength: 1, maxLength: 5 })
            .map((words) => words.join(" ")),
          (s) => {
            const words = s.trim().split(/\s+/).filter(Boolean);
            const result = getInitials(s);
            expect(result.length).toBe(words.length);
          },
        ),
      );
    });

    it("returns '?' for empty or whitespace-only strings", () => {
      fc.assert(
        fc.property(fc.string({ maxLength: 10 }), (s) => {
          fc.pre(s.trim().length === 0);
          expect(getInitials(s)).toBe("?");
        }),
      );
    });

    it("result never exceeds the number of words in the input", () => {
      fc.assert(
        fc.property(fc.string({ minLength: 1 }), (s) => {
          fc.pre(s.trim().length > 0);
          const wordCount = s.trim().split(/\s+/).filter(Boolean).length;
          const result = getInitials(s);
          if (result !== "?") {
            expect(result.length).toBeLessThanOrEqual(wordCount);
          }
        }),
      );
    });

    it("calling getInitials on a single-word result returns its first char", () => {
      fc.assert(
        fc.property(
          fc
            .array(fc.stringMatching(/^[a-zA-Z]{1,10}$/), { minLength: 2, maxLength: 5 })
            .map((words) => words.join(" ")),
          (s) => {
            const result = getInitials(s);
            // result is a single word (no spaces), so getInitials of it returns its first char
            const secondCall = getInitials(result);
            expect(secondCall).toBe(result[0].toUpperCase());
          },
        ),
      );
    });
  });

  describe("cn", () => {
    it("always returns a string and never throws", () => {
      fc.assert(
        fc.property(
          fc.array(fc.oneof(fc.string(), fc.constant(undefined), fc.constant(null), fc.constant(false)), {
            maxLength: 5,
          }),
          (inputs) => {
            expect(typeof cn(...(inputs as Parameters<typeof cn>))).toBe("string");
          },
        ),
      );
    });

    it("returns empty string when called with no args", () => {
      expect(cn()).toBe("");
    });

    it("includes both non-conflicting class names", () => {
      fc.assert(
        fc.property(fc.stringMatching(/^[a-z]{3,8}$/), fc.stringMatching(/^[a-z]{3,8}$/), (a, b) => {
          fc.pre(a !== b);
          const result = cn(a, b);
          expect(result).toContain(a);
          expect(result).toContain(b);
        }),
      );
    });
  });

  describe("formatCurrency", () => {
    it("always returns a string for any finite number", () => {
      fc.assert(
        fc.property(fc.float({ noNaN: true, noDefaultInfinity: true }), (n) => {
          expect(typeof formatCurrency(n)).toBe("string");
        }),
      );
    });

    it("always starts with '$' for positive amounts in USD (en-US)", () => {
      fc.assert(
        fc.property(fc.integer({ min: 1, max: 1000000 }), (n) => {
          expect(formatCurrency(n).startsWith("$")).toBe(true);
        }),
      );
    });

    it("default call and explicit USD give the same result", () => {
      fc.assert(
        fc.property(fc.integer({ min: 1, max: 1000000 }), (n) => {
          expect(formatCurrency(n)).toBe(formatCurrency(n, { currency: "USD" }));
        }),
      );
    });
  });
});
