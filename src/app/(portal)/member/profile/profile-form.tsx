"use client";

import { useRef, useState } from "react";

import { useForm } from "@tanstack/react-form";
import { useStore } from "@tanstack/react-store";
import { ChevronDown, Eye, Facebook, Instagram, Twitter, X } from "lucide-react";

import { DirectoryProfileCard } from "@/components/member/directory-profile-card";
import type { AttendanceResponse } from "@/lib/queries/camp-years";

import { type ProfileFormData, updateProfile } from "./actions";
import { ArrivalDepartureSection } from "./components/arrival-departure-section";
import { BasicInfoSection } from "./components/basic-info-section";
import type { Profile } from "./profile.types";

type SocialMedia = { instagram?: string; twitter?: string; tiktok?: string; facebook?: string };

const dietaryOptions = [
  { id: "none", label: "No dietary restrictions or allergies" },
  { id: "vegan", label: "Vegan" },
  { id: "vegetarian", label: "Vegetarian" },
  { id: "gluten_free", label: "Gluten-free" },
  { id: "dairy_free", label: "Dairy-free / Milk" },
  { id: "nut_allergy", label: "Nut allergy" },
  { id: "shellfish", label: "Shellfish allergy" },
  { id: "egg_allergy", label: "Egg allergy" },
  { id: "wheat_allergy", label: "Wheat allergy" },
];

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

const currentYear = new Date().getFullYear();
const campName = process.env.NEXT_PUBLIC_CAMP_NAME || "Camp";

interface Referrer {
  id: string;
  displayName: string;
  fullName: string | null;
}

interface ProfileFormProps {
  member: Profile;
  initialReferrer: Referrer | null;
  gravatarUrl?: string | null;
  onSave?: (data: ProfileFormData) => Promise<{ error?: string; success?: boolean }>;
}

export function ProfileForm({ member, initialReferrer, gravatarUrl = null, onSave }: ProfileFormProps) {
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const defaultValues: ProfileFormData = {
    first_name: member.first_name || "",
    last_name: member.last_name || "",
    playa_name: member.playa_name || "",
    phone: member.phone || "",
    referred_by_user_id: member.referred_by_user_id || null,
    emergency_contact_name: member.emergency_contact_name || "",
    emergency_contact_relationship: member.emergency_contact_relationship || "",
    emergency_contact_phone: member.emergency_contact_phone || "",
    birthday: member.birthday || "",
    arrival_date: member.arrival_date || "",
    arrival_time: (member.arrival_time as "" | "morning" | "afternoon" | "evening") || "",
    departure_date: member.departure_date || "",
    departure_time: (member.departure_time as "" | "morning" | "afternoon" | "evening") || "",
    attendance_response: (member.attendance_response as AttendanceResponse | null) ?? "undecided",
    is_build_week: member.is_build_week || false,
    build_arrival_date: member.build_arrival_date || "",
    is_strike: member.is_strike || false,
    transport_mode: (member.transport_mode as ProfileFormData["transport_mode"]) || undefined,
    burner_bus_arrival_date: member.burner_bus_arrival_date || "",
    burner_bus_arrival_time: member.burner_bus_arrival_time || "",
    departure_transport_mode:
      (member.departure_transport_mode as ProfileFormData["departure_transport_mode"]) || undefined,
    burner_bus_departure_date: (member.burner_bus_departure_date as string) || "",
    burner_bus_departure_time: (member.burner_bus_departure_time as string) || "",
    container_service: (member.container_service as string) || "",
    container_item_count: member.container_item_count || 0,
    container_shipping_notes: member.container_shipping_notes || "",
    dietary_restrictions: member.dietary_restrictions || [],
    other_allergies: member.other_allergies || "",
    has_epipen: member.has_epipen || false,
    wants_bike_rental: member.wants_bike_rental || false,
    bike_type_preference: (member.bike_type_preference as "ebike" | "pedal") || undefined,
    tshirt_size: member.tshirt_size || "",
    cook_or_clean_preference: (member.cook_or_clean_preference as "cook" | "clean" | "no_preference") || undefined,
    team_interests: member.team_interests || [],
    admin_title: member.admin_title || "",
    bio: member.bio || "",
    home_city: member.home_city || "",
    social_media: {
      instagram: (member.social_media as SocialMedia | null)?.instagram || "",
      twitter: (member.social_media as SocialMedia | null)?.twitter || "",
      tiktok: (member.social_media as SocialMedia | null)?.tiktok || "",
      facebook: (member.social_media as SocialMedia | null)?.facebook || "",
    },
    show_socials_in_directory: member.show_socials_in_directory || false,
    directory_name_display: (member.directory_name_display || "name") as "name" | "playa_name" | "both",
  };

  const form = useForm({
    defaultValues,
    onSubmit: async ({ value }) => {
      setIsSubmitting(true);
      setError(null);
      setSuccess(false);

      // Validate admin_title is required for admin users
      if (isAdmin && !value.admin_title?.trim()) {
        setError("Title/Position is required for camp leadership");
        setIsSubmitting(false);
        return;
      }

      const save = onSave ?? updateProfile;
      const result = await save(value);

      if (result.error) {
        setError(result.error);
      } else {
        setSuccess(true);
      }

      setIsSubmitting(false);
    },
  });

  const isAdmin = member.role === "admin" || member.role === "super_admin";

  const wantsBikeRental = useStore(form.store, (s) => s.values.wants_bike_rental);
  const watchedValues = useStore(form.store, (s) => s.values);

  return (
    <div className="space-y-6">
      {/* Directory Preview */}
      <button type="button" className="btn btn-outline btn-sm gap-2" onClick={() => dialogRef.current?.showModal()}>
        <Eye className="h-4 w-4" />
        Preview Directory Profile
      </button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-w-lg">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-bold text-lg">Directory Preview</h3>
            <form method="dialog">
              <button type="submit" className="btn btn-circle btn-ghost btn-sm">
                <X className="h-4 w-4" />
              </button>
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
            profilePhotoPath={member.profile_photo_path}
            gravatarUrl={gravatarUrl}
            bio={watchedValues.bio ?? null}
            homeCity={watchedValues.home_city ?? null}
            adminTitle={watchedValues.admin_title ?? null}
            role={member.role}
            is747Alumni={member.is_747_alumni}
            isAttendingThisYear={watchedValues.attendance_response === "attending"}
            yearJoined={member.year_joined}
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
        <BasicInfoSection form={form} member={member} isAdmin={isAdmin} initialReferrer={initialReferrer} />

        <details open className="group card overflow-hidden bg-base-100 shadow">
          <summary className="card-body cursor-pointer list-none pb-0 [&::-webkit-details-marker]:hidden">
            <div className="flex items-center justify-between">
              <h2 className="card-title">Attendance</h2>
              <ChevronDown className="h-5 w-5 shrink-0 text-base-content/40 transition-transform group-open:rotate-180" />
            </div>
          </summary>
          <div className="card-body pt-0">
            <form.Field name="attendance_response">
              {({ state, handleChange }) => (
                <fieldset className="fieldset space-y-3">
                  <legend className="fieldset-legend">
                    Will you be joining {campName} {currentYear}?
                  </legend>
                  <p className="text-base-content/60 text-sm">
                    You can change this later from your profile. Any answer here still gives you full access to the
                    portal.
                  </p>
                  <div className="grid gap-3 md:grid-cols-3">
                    <button
                      type="button"
                      className={`btn btn-outline justify-start text-left text-sm ${
                        state.value === "attending" ? "btn-success" : ""
                      }`}
                      onClick={() => handleChange("attending")}
                    >
                      <span className="font-medium">Yes, I'm attending!</span>
                    </button>
                    <button
                      type="button"
                      className={`btn btn-outline justify-start text-left text-sm ${
                        state.value === "not_attending" ? "btn-error" : ""
                      }`}
                      onClick={() => handleChange("not_attending")}
                    >
                      <span className="font-medium">Not this year</span>
                    </button>
                    <button
                      type="button"
                      className={`btn btn-outline justify-start text-left text-sm ${
                        state.value === "undecided" || !state.value ? "btn-neutral" : ""
                      }`}
                      onClick={() => handleChange("undecided")}
                    >
                      <span className="font-medium">I'm not sure yet</span>
                    </button>
                  </div>
                </fieldset>
              )}
            </form.Field>
          </div>
        </details>

        <ArrivalDepartureSection form={form} />

        <details open className="group card overflow-hidden bg-base-100 shadow">
          <summary className="card-body cursor-pointer list-none pb-0 [&::-webkit-details-marker]:hidden">
            <div className="flex items-center justify-between">
              <h2 className="card-title">Container Shipping</h2>
              <ChevronDown className="h-5 w-5 shrink-0 text-base-content/40 transition-transform group-open:rotate-180" />
            </div>
          </summary>
          <div className="card-body pt-0">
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
          </div>
        </details>

        <details open className="group card overflow-hidden bg-base-100 shadow">
          <summary className="card-body cursor-pointer list-none pb-0 [&::-webkit-details-marker]:hidden">
            <div className="flex items-center justify-between">
              <h2 className="card-title">Bike Rental</h2>
              <ChevronDown className="h-5 w-5 shrink-0 text-base-content/40 transition-transform group-open:rotate-180" />
            </div>
          </summary>
          <div className="card-body pt-0">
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
          </div>
        </details>

        <details open className="group card overflow-hidden bg-base-100 shadow">
          <summary className="card-body cursor-pointer list-none pb-0 [&::-webkit-details-marker]:hidden">
            <div className="flex items-center justify-between">
              <h2 className="card-title">Dietary Restrictions</h2>
              <ChevronDown className="h-5 w-5 shrink-0 text-base-content/40 transition-transform group-open:rotate-180" />
            </div>
          </summary>
          <div className="card-body pt-0">
            <p className="text-base-content/60 text-sm">
              We always have vegan/vegetarian and gluten-free options for our meals, but we need exact headcounts to
              make sure everyone is covered. Please select all that apply.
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
                        if (e.target.checked) {
                          if (option.id === "none") {
                            form.setFieldValue("dietary_restrictions", ["none"]);
                          } else {
                            const filtered = current.filter((d: string) => d !== "none");
                            form.setFieldValue("dietary_restrictions", [...filtered, option.id]);
                          }
                        } else {
                          form.setFieldValue(
                            "dietary_restrictions",
                            current.filter((d: string) => d !== option.id),
                          );
                        }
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
          </div>
        </details>

        <details open className="group card overflow-hidden bg-base-100 shadow">
          <summary className="card-body cursor-pointer list-none pb-0 [&::-webkit-details-marker]:hidden">
            <div className="flex items-center justify-between">
              <h2 className="card-title">Preferences</h2>
              <ChevronDown className="h-5 w-5 shrink-0 text-base-content/40 transition-transform group-open:rotate-180" />
            </div>
          </summary>
          <div className="card-body pt-0">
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
          </div>
        </details>

        <details open className="group card overflow-hidden bg-base-100 shadow">
          <summary className="card-body cursor-pointer list-none pb-0 [&::-webkit-details-marker]:hidden">
            <div className="flex items-center justify-between">
              <h2 className="card-title">Social Media</h2>
              <ChevronDown className="h-5 w-5 shrink-0 text-base-content/40 transition-transform group-open:rotate-180" />
            </div>
          </summary>
          <div className="card-body pt-0">
            <p className="text-base-content/60 text-sm">Connect your social accounts so other campers can find you</p>
            <div className="grid gap-4 md:grid-cols-2">
              <form.Field name="social_media.instagram">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend" htmlFor="social_instagram">
                      <Instagram className="mr-1 inline h-4 w-4" />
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
                      <Twitter className="mr-1 inline h-4 w-4" />X / Twitter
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
                      <Facebook className="mr-1 inline h-4 w-4" />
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
          </div>
        </details>

        <div className="sticky bottom-0 z-10 rounded-xl border border-base-300 bg-base-100 p-4 shadow-lg">
          <div className="flex items-center gap-4">
            <div className="min-w-0 flex-1">
              {error && <p className="truncate text-error text-sm">{error}</p>}
              {success && <p className="text-sm text-success">Profile updated!</p>}
            </div>
            <button type="submit" className="btn btn-primary shrink-0" disabled={isSubmitting}>
              {isSubmitting ? "Saving..." : "Save Profile"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
