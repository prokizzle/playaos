import type { ProfileFormData } from "../profile-form.schema";
import type { EventDateRange } from "./arrival-departure-section";

type TravelInput = Pick<ProfileFormData, "arrival_date" | "departure_date">;
interface TravelValidationInput {
  arrivesInBuildWeek: boolean;
  departsDuringStrike: boolean;
  isBuildWeek: boolean;
  isStrike: boolean;
}

export interface TransportPanelVisibility {
  arrivalBurnerBus: boolean;
  arrivalBurnerAir: boolean;
  arrivalPrivatePlane: boolean;
  departureBurnerBus: boolean;
  departureBurnerAir: boolean;
  departurePrivatePlane: boolean;
}

const parseIsoAsUtcDate = (iso: string): Date => {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1));
};

export const shiftDate = (iso: string, days: number): string => {
  const date = parseIsoAsUtcDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export const generateDateOptions = (startIso: string, endIso: string): { value: string; label: string }[] => {
  const options: { value: string; label: string }[] = [];
  const current = parseIsoAsUtcDate(startIso);
  const end = parseIsoAsUtcDate(endIso);

  while (current <= end) {
    const iso = current.toISOString().slice(0, 10);
    const label = current.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    });
    options.push({ value: iso, label });
    current.setUTCDate(current.getUTCDate() + 1);
  }

  return options;
};

export const buildTravelValidationInput = (
  values: TravelInput,
  eventDates: Pick<EventDateRange, "burnWeekStart" | "burnWeekEnd">,
  isBuildWeek: boolean,
  isStrike: boolean,
): TravelValidationInput => ({
  arrivesInBuildWeek: !!values.arrival_date && values.arrival_date < eventDates.burnWeekStart,
  departsDuringStrike: !!values.departure_date && values.departure_date > eventDates.burnWeekEnd,
  isBuildWeek,
  isStrike,
});

export const deriveTransportPanelVisibility = (
  transportMode: string | null | undefined,
  departureTransportMode: string | null | undefined,
): TransportPanelVisibility => ({
  arrivalBurnerBus: transportMode === "burner_bus",
  arrivalBurnerAir: transportMode === "burner_air",
  arrivalPrivatePlane: transportMode === "private_plane",
  departureBurnerBus: departureTransportMode === "burner_bus",
  departureBurnerAir: departureTransportMode === "burner_air",
  departurePrivatePlane: departureTransportMode === "private_plane",
});

export const shouldShowTravelWarnings = (warnings: string[]): boolean => warnings.length > 0;

export const shouldShowAirTravelNotice = (transportMode: string | null | undefined): boolean =>
  transportMode === "burner_air" || transportMode === "private_plane";
