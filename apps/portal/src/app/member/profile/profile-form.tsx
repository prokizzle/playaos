"use client";

import { useRef, useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";
import { useForm } from "@tanstack/react-form";
import { useStore } from "@tanstack/react-store";
import { ChevronDown, Eye, Link2, X } from "lucide-react";

import { DirectoryProfileCard } from "@/components/member/directory-profile-card";

import { type ProfileFormData, updateProfile } from "./actions";
import { ArrivalDepartureSection } from "./components/arrival-departure-section";
import { BasicInfoSection } from "./components/basic-info-section";
import type { Profile } from "./profile.types";
import { dietaryOptions, profileToFormData, toggleDietaryRestriction } from "./profile-transforms";

const teamOptions = [
  { id: "infrastructure", label: "Infrastructure", description: "Shade structures, furniture, camp build" },
  { id: "kitchen", label: "Kitchen", description: "Meal prep, cooking, Chilly operations" },
  { id: "power", label: "Power", description: "Generators, electrical, solar" },
  { id: "water", label: "Water", description: "Water delivery, gray/black pumping" },
  { id: "entertainment", label: "Entertainment", description: "Sound, DJing, events" },
  { id: "logistics", label: "Logistics", description: "Transport, caravans, supply runs" },
  { id: "placement", label: "Placement", description: "Camp layout, shelters, pods" },
  { id: "general", label: "General", description: "MOOP sweeps, ice runs, odd jobs" },
];

function ProfileSection({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <details open id={id} className="group card scroll-mt-4 overflow-hidden bg-base-100 shadow">
      <summary className="card-body cursor-pointer list-none pb-0 [&::-webkit-details-marker]:hidden">
        <div className="flex items-center justify-between">
          <h2 className="card-title">{title}</h2>
          <ChevronDown className="h-5 w-5 shrink-0 text-base-content/40 transition-transform group-open:rotate-180" />
        </div>
      </summary>
      <div className="card-body pt-0">{children}</div>
    </details>
  );
}

interface Referrer {
  id: string;
  displayName: string;
  fullName: string | null;
}

interface ProfileFormProps {
  member: Profile;
  /** The rendered scope's token (ADR-132); the member save re-authorizes it. Admin saves through `onSave` instead. */
  scopeToken?: string;
  initialReferrer: Referrer | null;
  gravatarUrl?: string | null;
  /** The rendered scope's year; feeds the build-week and strike presets. */
  year?: number;
  /** Set only on an event scope: attendance is per event, so the annual path and admin never show it. */
  eventName?: string;
  campLogisticsEnabled?: boolean;
  /** Comma-joined admin_teams label for the active year (PLA-1127) — read-only, assigned by an admin via /admin/settings/teams. */
  adminTeamLabel?: string | null;
  onSave?: (data: ProfileFormData) => Promise<Result<void>>;
}

export function ProfileForm({
  member,
  scopeToken,
  initialReferrer,
  gravatarUrl = null,
  year,
  eventName,
  campLogisticsEnabled = true,
  adminTeamLabel = null,
  onSave,
}: ProfileFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const defaultValues: ProfileFormData = profileToFormData(member);

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      setIsSubmitting(true);
      setError(null);
      setSuccess(false);

      const submissionValue = eventName ? value : { ...value, attendance_response: undefined };
      const result = onSave
        ? await onSave(submissionValue)
        : scopeToken
          ? await updateProfile(submissionValue, scopeToken)
          : { success: false as const, error: "This page is out of date. Reload and try again." };

      if (!result.success) {
        setError(result.error);
      } else {
        setSuccess(true);
      }

      setIsSubmitting(false);
    },
  });

  const wantsBikeRental = useStore(form.store, (s) => s.values.wants_bike_rental);
  const watchedValues = useStore(form.store, (s) => s.values);

  return (
    <div className="space-y-6">
      {/* Directory Preview */}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-2"
        onClick={() => dialogRef.current?.showModal()}
      >
        <Eye className="h-4 w-4" />
        Preview Directory Profile
      </Button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-w-lg">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-bold text-lg">Directory Preview</h3>
            <form method="dialog">
              <Button type="submit" variant="ghost" size="sm" className="btn-circle" aria-label="Close preview">
                <X className="h-4 w-4" />
              </Button>
            </form>
          </div>
          <p className="mb-4 text-base-content/60 text-sm">
            This is how your profile appears to other campmates in the directory.
          </p>
          <DirectoryProfileCard
            name={(() => {
              const fullName = `${watchedValues.first_name || ""} ${watchedValues.last_name || ""}`.trim();
              const parts = fullName.split(/\s+/);
              const shortName =
                parts.length <= 1 ? parts[0] || "Unknown" : `${parts[0]} ${parts[parts.length - 1][0]}.`;
              const pref = watchedValues.directory_name_display || "name";
              const playa = watchedValues.playa_name?.trim();
              if (pref === "playa_name") return playa || shortName;
              if (pref === "both") return playa ? `${shortName} "${playa}"` : shortName;
              return shortName;
            })()}
            profilePhotoPath={member.profilePhotoPath}
            gravatarUrl={gravatarUrl}
            bio={watchedValues.bio ?? null}
            homeCity={watchedValues.home_city ?? null}
            adminTitle={adminTeamLabel}
            role={member.role}
            customFields={member.customFields as Record<string, unknown> | null}
            // Attendance belongs to an event; the annual scope shows no attending badge.
            isAttendingThisYear={eventName ? watchedValues.attendance_response === "attending" : null}
            attendingLabel={eventName ? `Attending ${eventName}` : undefined}
            yearJoined={member.yearJoined}
            yearsAttended={(member.years_attended as number[] | null) ?? null}
            arrivalDate={watchedValues.arrival_date ?? null}
            departureDate={watchedValues.departure_date ?? null}
            socialMedia={watchedValues.social_media ?? null}
            showSocialsInDirectory={watchedValues.show_socials_in_directory ?? null}
            isPreview
          />
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          form.handleSubmit();
        }}
        className="space-y-6"
      >
        <BasicInfoSection form={form} member={member} initialReferrer={initialReferrer} />

        {eventName && (
          <ProfileSection title="Attendance">
            <form.Field name="attendance_response">
              {({ state, handleChange }) => (
                <fieldset className="fieldset space-y-3">
                  <legend className="fieldset-legend">{`Will you be joining ${eventName}?`}</legend>
                  <p className="text-base-content/60 text-sm">
                    You can change this later from your profile. Any answer here still gives you full access to the
                    portal.
                  </p>
                  <div className="grid gap-3 md:grid-cols-3">
                    <Button
                      type="button"
                      variant={state.value === "attending" ? "success" : "outline"}
                      className="justify-start text-left text-sm"
                      onClick={() => handleChange("attending")}
                    >
                      <span className="font-medium">Yes, I&apos;m attending!</span>
                    </Button>
                    <Button
                      type="button"
                      variant={state.value === "not_attending" ? "error" : "outline"}
                      className="justify-start text-left text-sm"
                      onClick={() => handleChange("not_attending")}
                    >
                      <span className="font-medium">Not this event</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className={`justify-start text-left text-sm ${
                        state.value === "undecided" || !state.value ? "btn-neutral" : ""
                      }`}
                      onClick={() => handleChange("undecided")}
                    >
                      <span className="font-medium">I'm not sure yet</span>
                    </Button>
                  </div>
                </fieldset>
              )}
            </form.Field>
          </ProfileSection>
        )}

        {campLogisticsEnabled && <ArrivalDepartureSection form={form} year={year} />}

        {campLogisticsEnabled && (
          <ProfileSection title="Container Shipping">
            <p className="text-base-content/60 text-sm">
              If you&apos;re shipping items to the playa via a container truck service, let us know the details below.
              We can help coordinate transport to get your stuff from the container to camp.
            </p>
            <div className="grid gap-4 md:grid-cols-2">
              <form.Field name="container_service">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset md:col-span-2">
                    <label className="fieldset-legend" htmlFor="container_service">
                      Container Service
                    </label>
                    <input
                      id="container_service"
                      placeholder="e.g., Bequipped LA, Camp Logistics SF"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
              <form.Field name="container_item_count">
                {({ state, handleChange }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="container_item_count">
                      Number of Items
                    </label>
                    <input
                      id="container_item_count"
                      type="number"
                      min="0"
                      className="input input-bordered w-full"
                      value={state.value || 0}
                      onChange={(e) => handleChange(Number.parseInt(e.target.value, 10) || 0)}
                    />
                  </fieldset>
                )}
              </form.Field>
              <form.Field name="container_shipping_notes">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="container_shipping_notes">
                      Item Description
                    </label>
                    <input
                      id="container_shipping_notes"
                      placeholder="e.g., Bike, 2 coolers, camping chair"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
            </div>
          </ProfileSection>
        )}

        {/* /member/bike-interest (the bike nudge email's link) lands here (playa-0i3qp.11.108). */}
        {campLogisticsEnabled && (
          <ProfileSection title="Bike Rental" id="bike-rental">
            <div className="space-y-4">
              <div className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  id="wants_bike_rental"
                  className="checkbox"
                  checked={wantsBikeRental}
                  onChange={(e) => {
                    form.setFieldValue("wants_bike_rental", e.target.checked);
                    if (!e.target.checked) {
                      form.setFieldValue("bike_type_preference", undefined);
                    }
                  }}
                />
                <label htmlFor="wants_bike_rental">I&apos;m interested in renting a bike</label>
              </div>

              {wantsBikeRental && (
                <fieldset className="fieldset ml-6">
                  <legend className="fieldset-legend">Bike Type Preference</legend>
                  <div className="space-y-2">
                    <label className="label cursor-pointer justify-start gap-3">
                      <input
                        type="radio"
                        name="bike_type_preference"
                        className="radio radio-primary"
                        checked={watchedValues.bike_type_preference === "ebike"}
                        onChange={() => form.setFieldValue("bike_type_preference", "ebike")}
                      />
                      <span>E-bike (electric)</span>
                    </label>
                    <label className="label cursor-pointer justify-start gap-3">
                      <input
                        type="radio"
                        name="bike_type_preference"
                        className="radio radio-primary"
                        checked={watchedValues.bike_type_preference === "pedal"}
                        onChange={() => form.setFieldValue("bike_type_preference", "pedal")}
                      />
                      <span>Regular pedal bike</span>
                    </label>
                  </div>
                </fieldset>
              )}
            </div>
          </ProfileSection>
        )}

        <ProfileSection title="Dietary Restrictions">
          <p className="text-base-content/60 text-sm">
            We always have vegan/vegetarian and gluten-free options for our meals, but we need exact headcounts to make
            sure everyone is covered. Please select all that apply.
          </p>
          <div className="space-y-4">
            <div className="grid gap-2 md:grid-cols-3">
              {dietaryOptions.map((option) => (
                <div key={option.id} className="flex items-center space-x-2">
                  <input
                    type="checkbox"
                    id={option.id}
                    className="checkbox"
                    checked={(watchedValues.dietary_restrictions || []).includes(option.id)}
                    onChange={(e) => {
                      const current = form.getFieldValue("dietary_restrictions") || [];
                      form.setFieldValue(
                        "dietary_restrictions",
                        toggleDietaryRestriction(current, option.id, e.target.checked),
                      );
                    }}
                  />
                  <label htmlFor={option.id}>{option.label}</label>
                </div>
              ))}
            </div>

            <form.Field name="other_allergies">
              {({ state, handleChange, handleBlur }) => (
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="other_allergies">
                    Other Allergies or Restrictions
                  </label>
                  <input
                    id="other_allergies"
                    placeholder="e.g., shellfish, soy, sesame"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                </fieldset>
              )}
            </form.Field>

            <div className="flex items-center space-x-2">
              <input
                type="checkbox"
                id="has_epipen"
                className="checkbox"
                checked={watchedValues.has_epipen}
                onChange={(e) => form.setFieldValue("has_epipen", e.target.checked)}
              />
              <label htmlFor="has_epipen">I carry an epipen</label>
            </div>
          </div>
        </ProfileSection>

        {campLogisticsEnabled && (
          <ProfileSection title="Preferences">
            <form.Field name="cook_or_clean_preference">
              {({ state, handleChange, handleBlur }) => (
                <fieldset className="fieldset">
                  <label htmlFor="cook_or_clean_preference" className="fieldset-legend">
                    Cook or Clean Preference
                  </label>
                  <select
                    id="cook_or_clean_preference"
                    className="select select-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value as "cook" | "clean" | "no_preference")}
                    onBlur={handleBlur}
                  >
                    <option value="">Select preference</option>
                    <option value="cook">Cook</option>
                    <option value="clean">Clean/Serve</option>
                    <option value="no_preference">No preference</option>
                  </select>
                </fieldset>
              )}
            </form.Field>

            <fieldset className="fieldset mt-4">
              <legend className="fieldset-legend">Camp Interests</legend>
              <p className="mb-2 text-base-content/60 text-sm">
                Which areas of camp would you like to help with? (Select all that apply)
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {teamOptions.map((team) => {
                  const interests = watchedValues.team_interests || [];
                  const checked = interests.includes(team.id);
                  return (
                    <label
                      key={team.id}
                      className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 hover:bg-base-200/50"
                    >
                      <input
                        type="checkbox"
                        className="checkbox checkbox-sm mt-0.5"
                        checked={checked}
                        onChange={(e) => {
                          const current = form.getFieldValue("team_interests") || [];
                          form.setFieldValue(
                            "team_interests",
                            e.target.checked ? [...current, team.id] : current.filter((t: string) => t !== team.id),
                          );
                        }}
                      />
                      <div>
                        <span className="font-medium text-sm">{team.label}</span>
                        <p className="text-base-content/50 text-xs">{team.description}</p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </ProfileSection>
        )}

        <ProfileSection title="Social Media">
          <p className="text-base-content/60 text-sm">Connect your social accounts so other campers can find you</p>
          <div className="grid gap-4 md:grid-cols-2">
            <form.Field name="social_media.instagram">
              {({ state, handleChange, handleBlur }) => (
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="social_instagram">
                    <Link2 className="mr-1 inline h-4 w-4" />
                    Instagram
                  </label>
                  <input
                    id="social_instagram"
                    placeholder="@handle"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                </fieldset>
              )}
            </form.Field>
            <form.Field name="social_media.twitter">
              {({ state, handleChange, handleBlur }) => (
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="social_twitter">
                    <Link2 className="mr-1 inline h-4 w-4" />X / Twitter
                  </label>
                  <input
                    id="social_twitter"
                    placeholder="@handle"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                </fieldset>
              )}
            </form.Field>
            <form.Field name="social_media.tiktok">
              {({ state, handleChange, handleBlur }) => (
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="social_tiktok">
                    TikTok
                  </label>
                  <input
                    id="social_tiktok"
                    placeholder="@handle"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                </fieldset>
              )}
            </form.Field>
            <form.Field name="social_media.facebook">
              {({ state, handleChange, handleBlur }) => (
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="social_facebook">
                    <Link2 className="mr-1 inline h-4 w-4" />
                    Facebook
                  </label>
                  <input
                    id="social_facebook"
                    placeholder="Profile URL or name"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                </fieldset>
              )}
            </form.Field>
          </div>
          <div className="mt-2 flex items-center space-x-2">
            <input
              type="checkbox"
              id="show_socials_in_directory"
              className="checkbox"
              checked={watchedValues.show_socials_in_directory}
              onChange={(e) => form.setFieldValue("show_socials_in_directory", e.target.checked)}
            />
            <label htmlFor="show_socials_in_directory">Show my social media in the member directory</label>
          </div>
        </ProfileSection>

        <div className="sticky bottom-0 z-10 rounded-xl border border-base-300 bg-base-100 p-4 shadow-lg">
          <div className="flex items-center gap-4">
            <div className="min-w-0 flex-1">
              {error && (
                <p role="alert" className="truncate text-error text-sm">
                  {error}
                </p>
              )}
              {success && (
                <p role="status" className="text-sm text-success">
                  Profile updated!
                </p>
              )}
            </div>
            <Button type="submit" variant="primary" className="shrink-0" disabled={isSubmitting}>
              {isSubmitting ? "Saving..." : "Save Profile"}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
