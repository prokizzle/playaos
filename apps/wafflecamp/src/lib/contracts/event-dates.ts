export interface TravelDateValidation {
  arrivesInBuildWeek: boolean;
  departsDuringStrike: boolean;
  isBuildWeek: boolean;
  isStrike: boolean;
}

export function validateTravelDates(
  data: TravelDateValidation,
): { valid: true } | { valid: false; warnings: string[] } {
  const warnings: string[] = [];

  if (data.arrivesInBuildWeek && !data.isBuildWeek) {
    warnings.push(
      "Your arrival date falls during build week \u2014 please join build crew or adjust your arrival date.",
    );
  }

  if (data.departsDuringStrike && !data.isStrike) {
    warnings.push(
      "Your departure date falls during strike \u2014 please join strike crew or adjust your departure date.",
    );
  }

  if (warnings.length > 0) {
    return { valid: false, warnings };
  }

  return { valid: true };
}
