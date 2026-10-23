import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { formatCurrency, getInitials } from "./utils";

describe("getInitials properties", () => {
  it("returns '?' for blank-only strings", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^\s*$/), (value) => {
        expect(getInitials(value)).toBe("?");
      }),
    );
  });

  it("returns uppercase initials of non-empty words", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.string({ minLength: 1 }).filter((word) => !/\s/.test(word)),
          { minLength: 1, maxLength: 6 },
        ),
        fc.array(fc.constantFrom(" ", "  ", "\t", "\n"), { maxLength: 6 }),
        (words, separators) => {
          const input = words
            .map((word, index) => {
              const separator = separators[index] ?? " ";
              return `${index === 0 ? "" : separator}${word}`;
            })
            .join("");

          const result = getInitials(input);
          const expected = words
            .map((word) => word[0])
            .join("")
            .toUpperCase();

          expect(result).toBe(expected || "?");
        },
      ),
    );
  });
});

describe("formatCurrency properties", () => {
  it("omits decimal fractions when noDecimals=true", () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true, noDefaultInfinity: true }), (amount) => {
        const value = formatCurrency(amount, { noDecimals: true });
        expect(value.includes("$")).toBe(true);
        expect(value.includes(".")).toBe(false);
      }),
    );
  });

  it("is deterministic for the same numeric input/options", () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true, noDefaultInfinity: true }), (amount) => {
        const options = { currency: "USD", locale: "en-US", minimumFractionDigits: 2, maximumFractionDigits: 2 };
        expect(formatCurrency(amount, options)).toBe(formatCurrency(amount, options));
      }),
    );
  });
});
