"use client";

import { useMemo } from "react";

import { useStore } from "@tanstack/react-store";
import { ChevronDown } from "lucide-react";

import type { ProfileFormData } from "../actions";
import type { ProfileFormInstance } from "../profile.types";

function generateDateOptions(startIso: string, endIso: string): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = [];
  const current = new Date(`${startIso}T12:00:00`);
  const end = new Date(`${endIso}T12:00:00`);
  while (current <= end) {
    const iso = current.toISOString().slice(0, 10);
    const label = current.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    options.push({ value: iso, label });
    current.setDate(current.getDate() + 1);
  }
  return options;
}

/** Build-week and strike preset days for the rendered scope's year (ADR-132: the scope's year, never the clock). */
function presetDateOptions(year: number) {
  return {
    buildWeek: generateDateOptions(`${year}-08-22`, `${year}-08-29`),
    strike: generateDateOptions(`${year}-09-07`, `${year}-09-13`),
  };
}

const transportModeOptions = [
  { value: "personal_vehicle", label: "Driving (personal vehicle)" },
  { value: "rv", label: "Driving (RV)" },
  { value: "rideshare", label: "Carpool / Rideshare" },
  { value: "burner_bus", label: "Burner Bus" },
  { value: "burner_air", label: "Burner Air (charter flight to playa)" },
  { value: "private_plane", label: "Private Plane" },
  { value: "other", label: "Other" },
];

interface ArrivalDepartureSectionProps {
  form: ProfileFormInstance;
  /**
   * The rendered scope's year. Without one (the admin editor) there are no presets, so build arrival
   * and strike departure take any date instead.
   */
  year?: number;
}

export function ArrivalDepartureSection({ form, year }: ArrivalDepartureSectionProps) {
  const presets = useMemo(() => (year === undefined ? null : presetDateOptions(year)), [year]);
  const isBuildWeek = useStore(form.store, (s) => s.values.is_build_week);
  const isStrike = useStore(form.store, (s) => s.values.is_strike);
  const transportMode = useStore(form.store, (s) => s.values.transport_mode);
  const departureTransportMode = useStore(form.store, (s) => s.values.departure_transport_mode);
  const watchedValues = useStore(form.store, (s) => s.values);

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
              {presets ? (
                <select
                  id="build_arrival_date"
                  className="select select-bordered w-full"
                  value={watchedValues.build_arrival_date || ""}
                  onChange={(e) => form.setFieldValue("build_arrival_date", e.target.value)}
                >
                  <option value="">I&apos;m not sure yet</option>
                  {presets.buildWeek.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="build_arrival_date"
                  type="date"
                  className="input input-bordered w-full"
                  value={watchedValues.build_arrival_date || ""}
                  onChange={(e) => form.setFieldValue("build_arrival_date", e.target.value)}
                />
              )}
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
              {presets ? (
                <select
                  id="departure_date_strike"
                  className="select select-bordered w-full"
                  value={watchedValues.departure_date || ""}
                  onChange={(e) => form.setFieldValue("departure_date", e.target.value)}
                >
                  <option value="">I&apos;m not sure yet</option>
                  {presets.strike.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="departure_date_strike"
                  type="date"
                  className="input input-bordered w-full"
                  value={watchedValues.departure_date || ""}
                  onChange={(e) => form.setFieldValue("departure_date", e.target.value)}
                />
              )}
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

          {(transportMode === "burner_air" || transportMode === "private_plane") && (
            <div className="rounded-lg border border-info/30 bg-info/10 p-3 text-base-content text-sm">
              Air travel to playa requires a minimum dues tier of <strong>Supporter ($2,747)</strong>. This will be
              enforced when you select your dues tier.
            </div>
          )}

          {transportMode === "burner_bus" && (
            <div className="grid gap-4 border-primary/30 border-l pl-4 md:grid-cols-2">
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

          {transportMode === "burner_air" && (
            <div className="grid gap-4 border-info/30 border-l pl-4 md:grid-cols-2">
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

          {transportMode === "private_plane" && (
            <div className="grid gap-4 border-info/30 border-l pl-4 md:grid-cols-2">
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

          {departureTransportMode === "burner_bus" && (
            <div className="grid gap-4 border-primary/30 border-l pl-4 md:grid-cols-2">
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

          {departureTransportMode === "burner_air" && (
            <div className="grid gap-4 border-info/30 border-l pl-4 md:grid-cols-2">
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

          {departureTransportMode === "private_plane" && (
            <div className="grid gap-4 border-info/30 border-l pl-4 md:grid-cols-2">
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
