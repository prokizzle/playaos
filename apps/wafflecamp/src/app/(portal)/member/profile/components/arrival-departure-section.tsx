"use client";

import { useMemo } from "react";

import { useSelector } from "@tanstack/react-store";
import { ChevronDown } from "lucide-react";

import { validateTravelDates } from "@/lib/contracts/event-dates";

import type { ProfileFormInstance } from "../profile.types";
import type { ProfileFormData } from "../profile-form.schema";
import {
  buildTravelValidationInput,
  deriveTransportPanelVisibility,
  generateDateOptions,
  shiftDate,
  shouldShowAirTravelNotice,
  shouldShowTravelWarnings,
} from "./arrival-departure-section.selectors";

const transportModeOptions = [
  { value: "personal_vehicle", label: "Driving (personal vehicle)" },
  { value: "rv", label: "Driving (RV)" },
  { value: "rideshare", label: "Carpool / Rideshare" },
  { value: "burner_bus", label: "Burner Bus" },
  { value: "burner_air", label: "Burner Air (charter flight to playa)" },
  { value: "private_plane", label: "Private Plane" },
  { value: "other", label: "Other" },
];

export interface EventDateRange {
  rangeStart: string;
  rangeEnd: string;
  burnWeekStart: string;
  burnWeekEnd: string;
}

interface ArrivalDepartureSectionProps {
  form: ProfileFormInstance;
  eventDates: EventDateRange;
}

export function ArrivalDepartureSection({ form, eventDates }: ArrivalDepartureSectionProps) {
  const buildWeekDateOptions = useMemo(
    () => generateDateOptions(eventDates.rangeStart, shiftDate(eventDates.burnWeekStart, -1)),
    [eventDates.rangeStart, eventDates.burnWeekStart],
  );
  const strikeDateOptions = useMemo(
    () => generateDateOptions(shiftDate(eventDates.burnWeekEnd, 1), eventDates.rangeEnd),
    [eventDates.burnWeekEnd, eventDates.rangeEnd],
  );
  const isBuildWeek = useSelector(form.store, (s) => s.values.is_build_week);
  const isStrike = useSelector(form.store, (s) => s.values.is_strike);
  const transportMode = useSelector(form.store, (s) => s.values.transport_mode);
  const departureTransportMode = useSelector(form.store, (s) => s.values.departure_transport_mode);
  const watchedValues = useSelector(form.store, (s) => s.values);
  const panelVisibility = deriveTransportPanelVisibility(transportMode, departureTransportMode);

  const travelWarnings = useMemo(() => {
    const result = validateTravelDates(
      buildTravelValidationInput(
        {
          arrival_date: watchedValues.arrival_date,
          departure_date: watchedValues.departure_date,
        },
        eventDates,
        isBuildWeek ?? false,
        isStrike ?? false,
      ),
    );
    return result.valid ? [] : result.warnings;
  }, [watchedValues.arrival_date, watchedValues.departure_date, isBuildWeek, isStrike, eventDates]);

  return (
    <details open className="group card overflow-hidden bg-base-100 shadow">
      <summary className="card-body cursor-pointer list-none pb-0 [&::-webkit-details-marker]:hidden">
        <div className="flex items-center justify-between">
          <h2 className="card-title">Arrival & Departure</h2>
          <ChevronDown className="h-5 w-5 shrink-0 text-base-content/40 transition-transform group-open:rotate-180" />
        </div>
      </summary>
      <div className="card-body pt-0">
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <fieldset className="fieldset">
              <div className="flex items-center justify-between">
                <label className="fieldset-legend" htmlFor="arrival_date">
                  Arrival Date
                </label>
                <label className="label cursor-pointer gap-2 p-0">
                  <span className="label-text text-xs">Unsure</span>
                  <input
                    type="checkbox"
                    className="checkbox checkbox-xs"
                    checked={!watchedValues.arrival_date}
                    onChange={(e) => {
                      if (e.target.checked) form.setFieldValue("arrival_date", "");
                    }}
                  />
                </label>
              </div>
              <form.Field name="arrival_date">
                {({ state, handleChange, handleBlur }) => (
                  <input
                    id="arrival_date"
                    type="date"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                )}
              </form.Field>
              <form.Field name="arrival_time">
                {({ state, handleChange, handleBlur }) => (
                  <select
                    id="arrival_time"
                    className="select select-bordered mt-2 w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value as "" | "morning" | "afternoon" | "evening")}
                    onBlur={handleBlur}
                  >
                    <option value="">Time of day (optional)</option>
                    <option value="morning">Morning (before noon)</option>
                    <option value="afternoon">Afternoon (noon–5pm)</option>
                    <option value="evening">Evening (after 5pm)</option>
                  </select>
                )}
              </form.Field>
            </fieldset>
            <fieldset className="fieldset">
              <div className="flex items-center justify-between">
                <label className="fieldset-legend" htmlFor="departure_date">
                  Departure Date
                </label>
                <label className="label cursor-pointer gap-2 p-0">
                  <span className="label-text text-xs">Unsure</span>
                  <input
                    type="checkbox"
                    className="checkbox checkbox-xs"
                    checked={!watchedValues.departure_date}
                    onChange={(e) => {
                      if (e.target.checked) form.setFieldValue("departure_date", "");
                    }}
                  />
                </label>
              </div>
              <form.Field name="departure_date">
                {({ state, handleChange, handleBlur }) => (
                  <input
                    id="departure_date"
                    type="date"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                )}
              </form.Field>
              <form.Field name="departure_time">
                {({ state, handleChange, handleBlur }) => (
                  <select
                    id="departure_time"
                    className="select select-bordered mt-2 w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value as "" | "morning" | "afternoon" | "evening")}
                    onBlur={handleBlur}
                  >
                    <option value="">Time of day (optional)</option>
                    <option value="morning">Morning (before noon)</option>
                    <option value="afternoon">Afternoon (noon–5pm)</option>
                    <option value="evening">Evening (after 5pm)</option>
                  </select>
                )}
              </form.Field>
            </fieldset>
          </div>

          {shouldShowTravelWarnings(travelWarnings) && (
            <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
              {travelWarnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          )}

          <div className="flex items-center space-x-2">
            <input
              type="checkbox"
              id="is_build_week"
              className="checkbox"
              checked={isBuildWeek}
              onChange={(e) => form.setFieldValue("is_build_week", e.target.checked)}
            />
            <label htmlFor="is_build_week">I&apos;m joining build week</label>
          </div>

          {isBuildWeek && (
            <fieldset className="fieldset ml-6">
              <label className="fieldset-legend" htmlFor="build_arrival_date">
                When can you arrive for Build Week?
              </label>
              <select
                id="build_arrival_date"
                className="select select-bordered w-full"
                value={watchedValues.build_arrival_date || ""}
                onChange={(e) => form.setFieldValue("build_arrival_date", e.target.value)}
              >
                <option value="">I&apos;m not sure yet</option>
                {buildWeekDateOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </fieldset>
          )}

          <div className="flex items-center space-x-2">
            <input
              type="checkbox"
              id="is_strike"
              className="checkbox"
              checked={isStrike}
              onChange={(e) => form.setFieldValue("is_strike", e.target.checked)}
            />
            <label htmlFor="is_strike">
              I&apos;m staying past the mandatory Saturday/Sunday strike shift to help with strike
            </label>
          </div>

          {isStrike && (
            <fieldset className="fieldset ml-6">
              <label className="fieldset-legend" htmlFor="departure_date_strike">
                I&apos;ll be helping with strike until
              </label>
              <select
                id="departure_date_strike"
                className="select select-bordered w-full"
                value={watchedValues.departure_date || ""}
                onChange={(e) => form.setFieldValue("departure_date", e.target.value)}
              >
                <option value="">I&apos;m not sure yet</option>
                {strikeDateOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-base-content/60 text-sm">This updates your departure date above</p>
            </fieldset>
          )}

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="transport_mode">
              How are you getting to the burn?
            </label>
            <select
              id="transport_mode"
              className="select select-bordered w-full"
              value={transportMode || ""}
              onChange={(e) =>
                form.setFieldValue("transport_mode", (e.target.value || undefined) as ProfileFormData["transport_mode"])
              }
            >
              <option value="">Select transport method</option>
              {transportModeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
              <option value="unsure">Unsure / Don&apos;t know yet</option>
            </select>
          </fieldset>

          {shouldShowAirTravelNotice(transportMode) && (
            <div className="rounded-lg border border-info/30 bg-info/10 p-3 text-base-content text-sm">
              Air travel to playa requires a minimum dues tier of <strong>Supporter ($2,747)</strong>. This will be
              enforced when you select your dues tier.
            </div>
          )}

          {panelVisibility.arrivalBurnerBus && (
            <div className="grid gap-4 border-primary/20 border-l-4 pl-4 md:grid-cols-2">
              <form.Field name="burner_bus_arrival_date">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="burner_bus_arrival_date">
                      Burner Bus Arrival Date
                    </label>
                    <input
                      id="burner_bus_arrival_date"
                      type="date"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
              <form.Field name="burner_bus_arrival_time">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="burner_bus_arrival_time">
                      Burner Bus Arrival Time
                    </label>
                    <input
                      id="burner_bus_arrival_time"
                      type="time"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
            </div>
          )}

          {panelVisibility.arrivalBurnerAir && (
            <div className="grid gap-4 border-info/20 border-l-4 pl-4 md:grid-cols-2">
              <form.Field name="burner_air_arrival_date">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="burner_air_arrival_date">
                      Flight Arrival Date
                    </label>
                    <input
                      id="burner_air_arrival_date"
                      type="date"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
              <form.Field name="burner_air_arrival_time">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="burner_air_arrival_time">
                      Flight Arrival Time
                    </label>
                    <input
                      id="burner_air_arrival_time"
                      type="time"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
            </div>
          )}

          {panelVisibility.arrivalPrivatePlane && (
            <div className="grid gap-4 border-info/20 border-l-4 pl-4 md:grid-cols-2">
              <form.Field name="private_plane_arrival_date">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="private_plane_arrival_date">
                      Flight Arrival Date
                    </label>
                    <input
                      id="private_plane_arrival_date"
                      type="date"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
              <form.Field name="private_plane_arrival_time">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="private_plane_arrival_time">
                      Flight Arrival Time
                    </label>
                    <input
                      id="private_plane_arrival_time"
                      type="time"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
            </div>
          )}

          <div className="divider before:bg-border after:bg-border" />

          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="departure_transport_mode">
              How are you leaving the burn?
            </label>
            <select
              id="departure_transport_mode"
              className="select select-bordered w-full"
              value={departureTransportMode || ""}
              onChange={(e) =>
                form.setFieldValue(
                  "departure_transport_mode",
                  (e.target.value || undefined) as ProfileFormData["departure_transport_mode"],
                )
              }
            >
              <option value="">Same as arrival</option>
              {transportModeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
              <option value="unsure">Unsure / Don&apos;t know yet</option>
            </select>
          </fieldset>

          {panelVisibility.departureBurnerBus && (
            <div className="grid gap-4 border-primary/20 border-l-4 pl-4 md:grid-cols-2">
              <form.Field name="burner_bus_departure_date">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="burner_bus_departure_date">
                      Burner Bus Departure Date
                    </label>
                    <input
                      id="burner_bus_departure_date"
                      type="date"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
              <form.Field name="burner_bus_departure_time">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="burner_bus_departure_time">
                      Burner Bus Departure Time
                    </label>
                    <input
                      id="burner_bus_departure_time"
                      type="time"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
            </div>
          )}

          {panelVisibility.departureBurnerAir && (
            <div className="grid gap-4 border-info/20 border-l-4 pl-4 md:grid-cols-2">
              <form.Field name="burner_air_departure_date">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="burner_air_departure_date">
                      Flight Departure Date
                    </label>
                    <input
                      id="burner_air_departure_date"
                      type="date"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
              <form.Field name="burner_air_departure_time">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="burner_air_departure_time">
                      Flight Departure Time
                    </label>
                    <input
                      id="burner_air_departure_time"
                      type="time"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
            </div>
          )}

          {panelVisibility.departurePrivatePlane && (
            <div className="grid gap-4 border-info/20 border-l-4 pl-4 md:grid-cols-2">
              <form.Field name="private_plane_departure_date">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="private_plane_departure_date">
                      Flight Departure Date
                    </label>
                    <input
                      id="private_plane_departure_date"
                      type="date"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
              <form.Field name="private_plane_departure_time">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="private_plane_departure_time">
                      Flight Departure Time
                    </label>
                    <input
                      id="private_plane_departure_time"
                      type="time"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
            </div>
          )}
        </div>
      </div>
    </details>
  );
}
