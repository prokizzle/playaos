import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { validateTravelDates } from "@/lib/contracts/event-dates";

describe("validateTravelDates properties", () => {
  it("is valid exactly when no warning condition is met", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (arrivesInBuildWeek, isBuildWeek, departsDuringStrike, isStrike) => {
          const result = validateTravelDates({
            arrivesInBuildWeek,
            isBuildWeek,
            departsDuringStrike,
            isStrike,
          });

          const shouldWarnBuild = arrivesInBuildWeek && !isBuildWeek;
          const shouldWarnStrike = departsDuringStrike && !isStrike;
          const expectedValid = !shouldWarnBuild && !shouldWarnStrike;

          expect(result.valid).toBe(expectedValid);
        },
      ),
    );
  });

  it("reports at most two warnings and they match triggered conditions", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (arrivesInBuildWeek, isBuildWeek, departsDuringStrike, isStrike) => {
          const result = validateTravelDates({
            arrivesInBuildWeek,
            isBuildWeek,
            departsDuringStrike,
            isStrike,
          });

          if (result.valid) {
            return;
          }

          const shouldWarnBuild = arrivesInBuildWeek && !isBuildWeek;
          const shouldWarnStrike = departsDuringStrike && !isStrike;
          const expectedCount = (shouldWarnBuild ? 1 : 0) + (shouldWarnStrike ? 1 : 0);

          // Tighten: assert the exact warning count for each truth-table cell
          // (1 or 2 warnings only when invalid; warnings array reflects only
          // triggered conditions — no spurious extras).
          expect(result.warnings.length).toBe(expectedCount);

          const hasBuildWarning = result.warnings.some((warning) => warning.includes("arrival date"));
          const hasStrikeWarning = result.warnings.some((warning) => warning.includes("departure date"));

          expect(hasBuildWarning).toBe(shouldWarnBuild);
          expect(hasStrikeWarning).toBe(shouldWarnStrike);
        },
      ),
    );
  });
});
