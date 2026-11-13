"use client";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";

import type { MemberSelfProfilePatch } from "@playaos/api-client";
import {
  PROFILE_DIETARY_OPTIONS,
  PROFILE_SHIRT_SIZES,
  PROFILE_TRANSPORT_OPTIONS,
  toggleProfileDietary,
} from "@playaos/ui";
import { ChevronDown } from "lucide-react";

import type { MemberProfileEditorProps, ProfileEditorSection, ProfileReferrer } from "./types.js";

export type {
  MemberProfileEditorProps,
  ProfileEditorOptions,
  ProfileEditorSection,
  ProfileEventDateRange,
  ProfileReferrer,
  ProfileTravelWindow,
} from "./types.js";

type MemberProfileUpdate = NonNullable<MemberSelfProfilePatch["profile"]>;
type MemberTravelUpdate = NonNullable<MemberSelfProfilePatch["campYear"]>;

const PROFILE_KEYS: Partial<Record<ProfileEditorSection, readonly (keyof MemberProfileUpdate)[]>> = {
  basic: [
    "firstName",
    "lastName",
    "phone",
    "playaName",
    "directoryNameDisplay",
    "bio",
    "homeCity",
    "referredByUserId",
    "emergencyContactName",
    "emergencyContactRelationship",
    "emergencyContactPhone",
    "birthday",
    "tshirtSize",
  ],
  dietary: ["dietaryRestrictions", "otherAllergies", "hasEpipen"],
  preferences: ["teamInterests"],
  social: ["socialMedia", "showSocialsInDirectory"],
};
const TRAVEL_KEYS: Partial<Record<ProfileEditorSection, readonly (keyof MemberTravelUpdate)[]>> = {
  attendance: ["attendanceResponse"],
  travel: [
    "arrivalDate",
    "departureDate",
    "arrivalTime",
    "departureTime",
    "isBuildWeek",
    "buildArrivalDate",
    "isStrike",
    "transportMode",
    "departureTransportMode",
    "burnerBusArrivalDate",
    "burnerBusArrivalTime",
    "burnerBusDepartureDate",
    "burnerBusDepartureTime",
    "burnerAirArrivalDate",
    "burnerAirArrivalTime",
    "burnerAirDepartureDate",
    "burnerAirDepartureTime",
    "privatePlaneArrivalDate",
    "privatePlaneArrivalTime",
    "privatePlaneDepartureDate",
    "privatePlaneDepartureTime",
  ],
  shipping: ["containerService", "containerItemCount", "containerShippingNotes"],
  bike: ["wantsBikeRental", "bikeTypePreference"],
  preferences: ["cookOrCleanPreference"],
};
function dateOptions(start: string, end: string) {
  const dates: string[] = [];
  const cursor = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  while (cursor <= last) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}
function shiftDate(value: string, days: number) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details open className="group card overflow-hidden bg-base-100 shadow">
      <summary className="card-body cursor-pointer list-none pb-0 [&::-webkit-details-marker]:hidden">
        <div className="flex items-center justify-between">
          <h2 className="card-title">{title}</h2>
          <ChevronDown
            aria-hidden="true"
            className="h-5 w-5 shrink-0 text-base-content/40 transition-transform group-open:rotate-180"
          />
        </div>
      </summary>
      <div className="card-body space-y-4 pt-0">{children}</div>
    </details>
  );
}
function Preview({ children, onClose, title }: { children: ReactNode; onClose: () => void; title: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const trigger = document.activeElement;
    ref.current?.showModal();
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} className="modal modal-middle" onClose={onClose}>
      <div className="modal-box">
        <h2 id={id} className="font-bold text-lg">
          {title}
        </h2>
        {children}
        <button type="button" className="btn btn-ghost mt-4" onClick={onClose}>
          Close
        </button>
      </div>
      <form method="dialog" className="modal-backdrop">
        <button type="submit">close</button>
      </form>
    </dialog>
  );
}
/** Edits public profile fields; requirements, identity, and annual policy remain server-owned. */
export function MemberProfileEditor({
  initialProfile,
  saveProfile,
  loadProfile,
  year,
  campName = "camp",
  sections = {},
  eventDates,
  options = {},
  referrers,
  renderDirectoryPreview,
  labels = {},
  className = "space-y-6",
  onRefresh,
  onError,
}: MemberProfileEditorProps) {
  // Burn-week phases offer build week and strike; an event's own window (or none) only bounds travel.
  const phases = eventDates && "burnWeekStart" in eventDates ? eventDates : null;
  const windowStart = phases ? undefined : eventDates?.rangeStart;
  const windowEnd = phases ? undefined : eventDates?.rangeEnd;
  const [profile, setProfile] = useState(initialProfile);
  const [draft, setDraft] = useState<MemberSelfProfilePatch>({});
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ProfileReferrer[]>([]);
  const [referrer, setReferrer] = useState(referrers?.initial ?? null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const referrerInitial = useRef(referrers?.initial ?? null);
  referrerInitial.current = referrers?.initial ?? null;
  const version = useRef(0);
  const ownerKey = `${initialProfile.profile.id}:${year}`;
  const owner = useRef(ownerKey);
  owner.current = ownerKey;
  const previousOwner = useRef(ownerKey);
  const acknowledgedOwner = useRef<string | null>(null);
  const mounted = useRef(true);
  const prefix = useId();
  const label = (key: string, fallback: string) => labels[key] ?? fallback;
  const enabled = (section: ProfileEditorSection) => sections[section] !== false;
  useEffect(() => {
    const changedOwner = previousOwner.current !== ownerKey;
    previousOwner.current = ownerKey;
    setProfile(initialProfile);
    setReading(false);
    version.current++;
    if (changedOwner) {
      setDraft({});
      setSaved(false);
      setConfirmed(false);
      setError(null);
      setReferrer(referrerInitial.current);
      setQuery("");
      setResults([]);
      setSearchError(null);
      setPreview(false);
      acknowledgedOwner.current = null;
    } else if (acknowledgedOwner.current === ownerKey) {
      // A newer canonical host snapshot confirms an acknowledged write even if an older read hangs.
      setDraft({});
      setSaved(false);
      setConfirmed(true);
      setError(null);
      acknowledgedOwner.current = null;
    }
  }, [initialProfile, ownerKey]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      version.current++;
    };
  }, []);
  useEffect(() => {
    let current = true;
    setResults([]);
    setSearchError(null);
    if (!referrers || query.trim().length < 2) return;
    const timer = setTimeout(() => {
      void referrers
        .search(query)
        .then((rows) => {
          if (current) setResults(rows);
        })
        .catch(() => {
          if (current) setSearchError("Member search is unavailable. Please try again.");
        });
    }, 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, referrers]);
  function changeProfile<K extends keyof MemberProfileUpdate>(key: K, value: MemberProfileUpdate[K]) {
    setDraft((current) => ({ ...current, profile: { ...current.profile, [key]: value } }));
    setConfirmed(false);
  }
  function changeTravel<K extends keyof MemberTravelUpdate>(key: K, value: MemberTravelUpdate[K]) {
    setDraft((current) => ({ ...current, campYear: { ...current.campYear, [key]: value } }));
    setConfirmed(false);
  }
  const p = <K extends keyof MemberProfileUpdate>(key: K) =>
    draft.profile && key in draft.profile ? draft.profile[key] : profile.profile[key];
  const t = <K extends keyof MemberTravelUpdate>(key: K) =>
    draft.campYear && key in draft.campYear ? draft.campYear[key] : profile.campYear?.[key];
  function patch(): MemberSelfProfilePatch {
    const allowedProfile = Object.entries(PROFILE_KEYS)
      .filter(([section]) => enabled(section as ProfileEditorSection))
      .flatMap(([, keys]) => keys);
    const allowedTravel = Object.entries(TRAVEL_KEYS)
      .filter(
        ([section]) =>
          enabled(section as ProfileEditorSection) &&
          (section !== "travel" || !!eventDates) &&
          (section !== "shipping" || options.containerAvailable !== false),
      )
      .flatMap(([, keys]) => keys);
    const profilePatch = Object.fromEntries(
      Object.entries(draft.profile ?? {}).filter(([key]) => allowedProfile.includes(key as keyof MemberProfileUpdate)),
    ) as MemberProfileUpdate;
    const travelPatch = Object.fromEntries(
      Object.entries(draft.campYear ?? {}).filter(([key]) => allowedTravel.includes(key as keyof MemberTravelUpdate)),
    ) as MemberTravelUpdate;
    return {
      year,
      ...(Object.keys(profilePatch).length ? { profile: profilePatch } : {}),
      ...(Object.keys(travelPatch).length ? { campYear: travelPatch } : {}),
      ...(enabled("basic") && options.attendanceYears && draft.yearsAttended !== undefined
        ? { yearsAttended: draft.yearsAttended }
        : {}),
    };
  }
  async function refresh() {
    const request = ++version.current;
    setReading(true);
    setError(null);
    try {
      const next = await loadProfile();
      if (request === version.current) {
        setProfile(next);
        setDraft({});
        setSaved(false);
        setConfirmed(true);
        acknowledgedOwner.current = null;
        onRefresh?.();
      }
    } catch (cause) {
      if (request === version.current) {
        setError("Your profile was saved, but could not be refreshed. Retry loading your profile.");
        onError?.(cause);
      }
    } finally {
      if (request === version.current) setReading(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saved || saving || reading) return;
    const changes = patch();
    if (!changes.profile && !changes.campYear && changes.yearsAttended === undefined) return;
    setSaving(true);
    setError(null);
    setConfirmed(false);
    const writeOwner = owner.current;
    try {
      await saveProfile(changes);
    } catch (cause) {
      setSaving(false);
      if (mounted.current && writeOwner === owner.current) {
        setError(cause instanceof Error ? cause.message : "Failed to save profile");
        onError?.(cause);
      }
      return;
    }
    // A completed write must not keep a newer host snapshot locked behind an obsolete read.
    setSaving(false);
    if (!mounted.current || writeOwner !== owner.current) return;
    acknowledgedOwner.current = writeOwner;
    setSaved(true);
    await refresh();
  }

  function field(key: keyof MemberProfileUpdate, fallback: string, type = "text", choices?: readonly string[]) {
    const id = `${prefix}-${key}`;
    const value = p(key);
    const change = (text: string) => {
      if (key === "directoryNameDisplay" && !text) return;
      changeProfile(
        key,
        (text || (key === "firstName" || key === "lastName" ? "" : null)) as MemberProfileUpdate[typeof key],
      );
    };
    return (
      <fieldset key={key} className="fieldset">
        <label className="fieldset-legend" htmlFor={id}>
          {label(key, fallback)}
        </label>
        {choices ? (
          <select
            id={id}
            className="select select-bordered w-full"
            value={typeof value === "string" ? value : ""}
            onChange={(event) => change(event.target.value)}
          >
            <option value="" disabled={key === "directoryNameDisplay"}>
              Select
            </option>
            {choices.map((choice) => (
              <option key={choice} value={choice}>
                {key === "directoryNameDisplay"
                  ? choice === "name"
                    ? "Real name only (First L.)"
                    : choice === "playa_name"
                      ? "Playa name only"
                      : "Both (First L. + playa name)"
                  : choice}
              </option>
            ))}
          </select>
        ) : type === "textarea" ? (
          <textarea
            id={id}
            className="textarea textarea-bordered w-full"
            value={typeof value === "string" ? value : ""}
            maxLength={key === "bio" ? 500 : undefined}
            onChange={(event) => change(event.target.value)}
          />
        ) : (
          <input
            id={id}
            type={type}
            className="input input-bordered w-full"
            required={key === "firstName"}
            maxLength={key === "playaName" ? 50 : undefined}
            value={typeof value === "string" ? value : ""}
            onChange={(event) => change(event.target.value)}
          />
        )}
      </fieldset>
    );
  }
  function travelField(key: keyof MemberTravelUpdate, fallback: string, type = "date", min?: string, max?: string) {
    const id = `${prefix}-${key}`;
    const value = t(key);
    return (
      <fieldset key={key} className="fieldset">
        <label className="fieldset-legend" htmlFor={id}>
          {label(key, fallback)}
        </label>
        <input
          id={id}
          className="input input-bordered w-full"
          type={type}
          min={min}
          max={max}
          value={typeof value === "string" || typeof value === "number" ? value : ""}
          onChange={(event) =>
            changeTravel(
              key,
              (event.target.value === ""
                ? null
                : type === "number"
                  ? Number(event.target.value)
                  : event.target.value) as MemberTravelUpdate[typeof key],
            )
          }
        />
      </fieldset>
    );
  }
  function checkbox(id: string, text: string, checked: boolean, change: (checked: boolean) => void) {
    return (
      <label key={id} className="flex cursor-pointer items-start gap-3">
        <input
          id={`${prefix}-${id}`}
          type="checkbox"
          className="checkbox checkbox-sm"
          checked={checked}
          onChange={(event) => change(event.target.checked)}
        />
        <span>{label(id, text)}</span>
      </label>
    );
  }
  function transport(key: "transportMode" | "departureTransportMode", title: string) {
    return (
      <fieldset className="fieldset">
        <label className="fieldset-legend" htmlFor={`${prefix}-${key}`}>
          {label(key, title)}
        </label>
        <select
          id={`${prefix}-${key}`}
          className="select select-bordered w-full"
          value={t(key) ?? ""}
          onChange={(event) =>
            changeTravel(
              key,
              (!event.target.value || event.target.value === "unsure"
                ? null
                : event.target.value) as MemberTravelUpdate[typeof key],
            )
          }
        >
          <option value="">{key === "departureTransportMode" ? "Same as arrival" : "Select transport method"}</option>
          {PROFILE_TRANSPORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
          <option value="unsure">Unsure / Don't know yet</option>
        </select>
      </fieldset>
    );
  }
  function specialDate(key: "buildArrivalDate" | "departureDate", title: string, start: string, end: string) {
    return (
      <fieldset className="fieldset ml-6">
        <label className="fieldset-legend" htmlFor={`${prefix}-${key}-special`}>
          {label(`${key}Special`, title)}
        </label>
        <select
          id={`${prefix}-${key}-special`}
          className="select select-bordered w-full"
          value={t(key) ?? ""}
          onChange={(event) => changeTravel(key, event.target.value || null)}
        >
          <option value="">I'm not sure yet</option>
          {dateOptions(start, end).map((date) => (
            <option key={date} value={date}>
              {new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
                weekday: "long",
                month: "long",
                day: "numeric",
                timeZone: "UTC",
              })}
            </option>
          ))}
        </select>
      </fieldset>
    );
  }
  const years = draft.yearsAttended ?? profile.yearsAttended;
  const social = p("socialMedia") ?? {};
  return (
    <div className={className}>
      {renderDirectoryPreview && (
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setPreview(true)}>
          {label("preview", "Preview directory profile")}
        </button>
      )}
      <form onSubmit={(event) => void submit(event)} className="space-y-6" aria-busy={saving || reading}>
        <fieldset disabled={saving || reading || saved} className="space-y-6">
          {enabled("basic") && (
            <Section title={label("basic", "Basic Information")}>
              <div className="grid gap-4 md:grid-cols-2">
                {field("firstName", "First Name *")}
                {field("lastName", "Last Name")}
              </div>
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={`${prefix}-email`}>
                  Email
                </label>
                <input
                  id={`${prefix}-email`}
                  className="input input-bordered w-full"
                  value={profile.profile.email ?? ""}
                  disabled
                  readOnly
                />
              </fieldset>
              {field("phone", "Phone", "tel")}
              {field("playaName", "Playa Name")}
              {field("directoryNameDisplay", "Directory Display Name", "text", ["name", "playa_name", "both"])}
              {field("bio", "Bio", "textarea")}
              {field("homeCity", "Home City")}
              {referrers && (
                <fieldset className="fieldset">
                  <legend className="fieldset-legend">{label("referrer", `Who referred you to ${campName}?`)}</legend>
                  {referrer ? (
                    <div>
                      {referrer.name}
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => {
                          setReferrer(null);
                          changeProfile("referredByUserId", null);
                        }}
                      >
                        Remove referrer
                      </button>
                    </div>
                  ) : (
                    <>
                      <label htmlFor={`${prefix}-search`} className="sr-only">
                        Search members
                      </label>
                      <input
                        id={`${prefix}-search`}
                        className="input input-bordered w-full"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        placeholder="Search members"
                      />
                      <ul>
                        {results.map((row) => (
                          <li key={row.id}>
                            <button
                              type="button"
                              className="btn btn-ghost"
                              onClick={() => {
                                setReferrer(row);
                                changeProfile("referredByUserId", row.id);
                                setQuery("");
                              }}
                            >
                              {row.name}
                            </button>
                          </li>
                        ))}
                      </ul>
                      {searchError && <p role="alert">{searchError}</p>}
                    </>
                  )}
                </fieldset>
              )}
              {(options.attendanceYears || profile.yearsAttended.length > 0) && (
                <fieldset className="fieldset">
                  <legend className="fieldset-legend">{label("yearsAttended", `Years at ${campName}`)}</legend>
                  <div className="flex flex-wrap gap-2">
                    {options.attendanceYears
                      ? options.attendanceYears.map((value) =>
                          checkbox(`year-${value}`, String(value), years.includes(value), (checked) => {
                            setConfirmed(false);
                            setDraft((current) => ({
                              ...current,
                              yearsAttended: checked ? [...years, value] : years.filter((item) => item !== value),
                            }));
                          }),
                        )
                      : [...profile.yearsAttended]
                          .sort((a, b) => b - a)
                          .map((value) => (
                            <span key={value} className="badge badge-primary badge-lg">
                              {value}
                            </span>
                          ))}
                  </div>
                </fieldset>
              )}
              <fieldset className="fieldset">
                <legend className="fieldset-legend">Emergency Contact</legend>
                <div className="grid gap-4 md:grid-cols-2">
                  {field("emergencyContactName", "Contact Name")}
                  {field("emergencyContactRelationship", "Relationship")}
                  {field("emergencyContactPhone", "Contact Phone", "tel")}
                </div>
              </fieldset>
              {field("birthday", "Birthday", "date")}
              {field("tshirtSize", "T-shirt Size", "text", options.shirtSizes ?? PROFILE_SHIRT_SIZES)}
            </Section>
          )}
          {enabled("attendance") && (
            <Section title={label("attendance", "Attendance")}>
              <fieldset className="fieldset">
                <legend className="fieldset-legend">
                  {label("attendanceQuestion", `Will you be joining ${campName} ${year}?`)}
                </legend>
                <p className="text-base-content/60 text-sm">
                  {label(
                    "attendanceHelp",
                    "You can change this later from your profile. Any answer here still gives you full access to the portal.",
                  )}
                </p>
                <div className="grid gap-3 md:grid-cols-3">
                  {(["attending", "not_attending", "undecided"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={t("attendanceResponse") === value}
                      className={`btn h-auto py-3 ${t("attendanceResponse") === value ? "btn-primary" : "btn-outline"}`}
                      onClick={() => changeTravel("attendanceResponse", value)}
                    >
                      {label(
                        value,
                        value === "attending"
                          ? "Yes, I'm attending!"
                          : value === "not_attending"
                            ? "Not this year"
                            : "I'm not sure yet",
                      )}
                    </button>
                  ))}
                </div>
              </fieldset>
            </Section>
          )}
          {enabled("travel") &&
            (eventDates ? (
              <Section title={label("travel", "Arrival & Departure")}>
                <div className="grid gap-4 md:grid-cols-2">
                  {travelField("arrivalDate", "Arrival Date", "date", windowStart, windowEnd)}
                  {travelField("departureDate", "Departure Date", "date", windowStart, windowEnd)}
                </div>
                <div className="grid gap-4 md:grid-cols-2">
                  {(["arrivalTime", "departureTime"] as const).map((key) => (
                    <fieldset key={key} className="fieldset">
                      <label className="fieldset-legend" htmlFor={`${prefix}-${key}`}>
                        {key === "arrivalTime" ? "Arrival time" : "Departure time"}
                      </label>
                      <select
                        id={`${prefix}-${key}`}
                        className="select select-bordered w-full"
                        value={t(key) ?? ""}
                        onChange={(event) =>
                          changeTravel(key, (event.target.value || null) as MemberTravelUpdate[typeof key])
                        }
                      >
                        <option value="">Time of day (optional)</option>
                        <option value="morning">Morning (before noon)</option>
                        <option value="afternoon">Afternoon (noon–5pm)</option>
                        <option value="evening">Evening (after 5pm)</option>
                      </select>
                    </fieldset>
                  ))}
                </div>
                {phases && (
                  <>
                    {checkbox("isBuildWeek", "I'm joining build week", !!t("isBuildWeek"), (checked) =>
                      changeTravel("isBuildWeek", checked),
                    )}
                    {t("isBuildWeek") &&
                      specialDate(
                        "buildArrivalDate",
                        "When can you arrive for Build Week?",
                        phases.rangeStart,
                        shiftDate(phases.burnWeekStart, -1),
                      )}
                    {checkbox(
                      "isStrike",
                      "I'm staying past the mandatory Saturday/Sunday strike shift to help with strike",
                      !!t("isStrike"),
                      (checked) => changeTravel("isStrike", checked),
                    )}
                    {t("isStrike") &&
                      specialDate(
                        "departureDate",
                        "I'll be helping with strike until",
                        shiftDate(phases.burnWeekEnd, 1),
                        phases.rangeEnd,
                      )}
                    {t("arrivalDate") && String(t("arrivalDate")) < phases.burnWeekStart && !t("isBuildWeek") && (
                      <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
                        {label(
                          "buildWarning",
                          "Your arrival date falls during build week — please join build crew or adjust your arrival date.",
                        )}
                      </p>
                    )}
                    {t("departureDate") && String(t("departureDate")) > phases.burnWeekEnd && !t("isStrike") && (
                      <p className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm">
                        {label(
                          "strikeWarning",
                          "Your departure date falls during strike — please join strike crew or adjust your departure date.",
                        )}
                      </p>
                    )}
                  </>
                )}
                <div className="grid gap-4 md:grid-cols-2">
                  {transport("transportMode", "Arrival Transportation")}
                  {transport("departureTransportMode", "Departure Transportation")}
                </div>
                {(
                  [
                    {
                      mode: "burner_bus",
                      title: "Burner Bus",
                      arrivalDate: "burnerBusArrivalDate",
                      arrivalTime: "burnerBusArrivalTime",
                      departureDate: "burnerBusDepartureDate",
                      departureTime: "burnerBusDepartureTime",
                    },
                    {
                      mode: "burner_air",
                      title: "Burner Air",
                      arrivalDate: "burnerAirArrivalDate",
                      arrivalTime: "burnerAirArrivalTime",
                      departureDate: "burnerAirDepartureDate",
                      departureTime: "burnerAirDepartureTime",
                    },
                    {
                      mode: "private_plane",
                      title: "Private Plane",
                      arrivalDate: "privatePlaneArrivalDate",
                      arrivalTime: "privatePlaneArrivalTime",
                      departureDate: "privatePlaneDepartureDate",
                      departureTime: "privatePlaneDepartureTime",
                    },
                  ] as const
                ).map((carrier) => (
                  <div key={carrier.mode}>
                    {t("transportMode") === carrier.mode && (
                      <fieldset className="space-y-3">
                        <legend className="font-medium">{carrier.title} Arrival</legend>
                        {travelField(carrier.arrivalDate, `${carrier.title} Arrival Date`, "date")}
                        {travelField(carrier.arrivalTime, `${carrier.title} Arrival Time`, "time")}
                      </fieldset>
                    )}
                    {t("departureTransportMode") === carrier.mode && (
                      <fieldset className="space-y-3">
                        <legend className="font-medium">{carrier.title} Departure</legend>
                        {travelField(carrier.departureDate, `${carrier.title} Departure Date`, "date")}
                        {travelField(carrier.departureTime, `${carrier.title} Departure Time`, "time")}
                      </fieldset>
                    )}
                  </div>
                ))}
              </Section>
            ) : (
              <Section title={label("travel", "Arrival & Departure")}>
                <p>
                  {label(
                    "eventDatesUnavailable",
                    "Event dates are not available yet. Travel details can be updated when dates are announced.",
                  )}
                </p>
              </Section>
            ))}
          {enabled("shipping") && (
            <Section title={label("shipping", "Container Shipping")}>
              {options.containerAvailable === false ? (
                <p>{label("containerUnavailable", "Container shipping is not available.")}</p>
              ) : (
                <>
                  {travelField("containerService", "Container Service", "text")}
                  {travelField("containerItemCount", "Number of Items", "number", "0")}
                  {travelField("containerShippingNotes", "Item Description", "text")}
                </>
              )}
            </Section>
          )}
          {enabled("bike") && (
            <Section title={label("bike", "Bike Rental")}>
              {checkbox("wantsBikeRental", "I'm interested in renting a bike", !!t("wantsBikeRental"), (checked) => {
                changeTravel("wantsBikeRental", checked);
                if (!checked) changeTravel("bikeTypePreference", null);
              })}
              {t("wantsBikeRental") && (
                <fieldset className="fieldset">
                  <legend className="fieldset-legend">Bike Type Preference</legend>
                  {(["ebike", "pedal"] as const).map((value) => (
                    <label key={value} className="flex items-center gap-3">
                      <input
                        className="radio radio-sm"
                        type="radio"
                        name={`${prefix}-bike`}
                        checked={t("bikeTypePreference") === value}
                        onChange={() => changeTravel("bikeTypePreference", value)}
                      />
                      {value === "ebike" ? "E-bike" : "Pedal bike"}
                    </label>
                  ))}
                </fieldset>
              )}
            </Section>
          )}
          {enabled("dietary") && (
            <Section title={label("dietary", "Dietary Restrictions")}>
              {(options.dietary ?? PROFILE_DIETARY_OPTIONS).map((choice) =>
                checkbox(choice.id, choice.label, (p("dietaryRestrictions") ?? []).includes(choice.id), () =>
                  changeProfile("dietaryRestrictions", toggleProfileDietary(p("dietaryRestrictions") ?? [], choice.id)),
                ),
              )}
              {field("otherAllergies", "Other Allergies")}
              {checkbox("hasEpipen", "I carry an epipen", !!p("hasEpipen"), (checked) =>
                changeProfile("hasEpipen", checked),
              )}
            </Section>
          )}
          {enabled("preferences") && (
            <Section title={label("preferences", "Preferences")}>
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor={`${prefix}-cook`}>
                  Cook or Clean Preference
                </label>
                <select
                  id={`${prefix}-cook`}
                  className="select select-bordered w-full"
                  value={t("cookOrCleanPreference") ?? ""}
                  onChange={(event) =>
                    changeTravel(
                      "cookOrCleanPreference",
                      (event.target.value || null) as MemberTravelUpdate["cookOrCleanPreference"],
                    )
                  }
                >
                  <option value="">Select preference</option>
                  <option value="cook">Cook</option>
                  <option value="clean">Clean/Serve</option>
                  <option value="no_preference">No preference</option>
                </select>
              </fieldset>
              <fieldset className="fieldset">
                <legend className="fieldset-legend">Camp Interests</legend>
                {(options.teams ?? []).map((team) => (
                  <div key={team.id}>
                    {checkbox(team.id, team.label, (p("teamInterests") ?? []).includes(team.id), (checked) =>
                      changeProfile(
                        "teamInterests",
                        checked
                          ? [...(p("teamInterests") ?? []), team.id]
                          : (p("teamInterests") ?? []).filter((id) => id !== team.id),
                      ),
                    )}
                    {team.description && <p className="text-base-content/50 text-xs">{team.description}</p>}
                  </div>
                ))}
              </fieldset>
            </Section>
          )}
          {enabled("social") && (
            <Section title={label("social", "Social Media")}>
              {(["instagram", "twitter", "tiktok", "facebook"] as const).map((key) => (
                <fieldset key={key} className="fieldset">
                  <label className="fieldset-legend" htmlFor={`${prefix}-${key}`}>
                    {key === "twitter" ? "X (Twitter)" : key[0].toUpperCase() + key.slice(1)}
                  </label>
                  <input
                    id={`${prefix}-${key}`}
                    className="input input-bordered w-full"
                    value={social[key] ?? ""}
                    onChange={(event) => changeProfile("socialMedia", { ...social, [key]: event.target.value || null })}
                  />
                </fieldset>
              ))}
              {checkbox(
                "showSocialsInDirectory",
                "Show my social media in the member directory",
                !!p("showSocialsInDirectory"),
                (checked) => changeProfile("showSocialsInDirectory", checked),
              )}
            </Section>
          )}
        </fieldset>
        {error && (
          <p role="alert" className="alert alert-error text-sm">
            {error}
          </p>
        )}
        {saved && !reading && (
          <button type="button" className="btn btn-outline" onClick={() => void refresh()}>
            {label("retry", "Retry loading profile")}
          </button>
        )}
        {confirmed && (
          <p role="status" className="text-success">
            {label("success", "Profile saved successfully!")}
          </p>
        )}
        <button type="submit" className="btn btn-primary" disabled={saving || reading || saved}>
          {saving
            ? label("saving", "Saving…")
            : reading
              ? label("loading", "Loading profile…")
              : label("save", "Save Changes")}
        </button>
      </form>
      {preview && renderDirectoryPreview && (
        <Preview title={label("preview", "Directory Preview")} onClose={() => setPreview(false)}>
          {renderDirectoryPreview({ draft: patch(), profile })}
        </Preview>
      )}
    </div>
  );
}
