"use client";

import { useEffect, useState } from "react";

import { Button } from "@playaos/ui-kit";
import { ChevronDown, Search, X } from "lucide-react";

import { searchMembers } from "../actions";
import type { Profile, ProfileFormInstance } from "../profile.types";

interface Referrer {
  id: string;
  displayName: string;
  fullName: string | null;
}

const tshirtSizes = ["XS", "S", "M", "L", "XL", "2XL", "3XL"];

interface BasicInfoSectionProps {
  form: ProfileFormInstance;
  member: Profile;
  isAdmin: boolean;
  initialReferrer: Referrer | null;
}

export function BasicInfoSection({ form, member, isAdmin, initialReferrer }: BasicInfoSectionProps) {
  const [referrer, setReferrer] = useState<Referrer | null>(initialReferrer);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Referrer[]>([]);
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    async function search() {
      if (searchQuery.length < 2) {
        setSearchResults([]);
        return;
      }

      setIsSearching(true);
      const results = await searchMembers(searchQuery);
      setSearchResults(results);
      setIsSearching(false);
    }

    const debounce = setTimeout(search, 300);
    return () => clearTimeout(debounce);
  }, [searchQuery]);

  return (
    <details open className="group card overflow-hidden bg-base-100 shadow">
      <summary className="card-body cursor-pointer list-none pb-0 [&::-webkit-details-marker]:hidden">
        <div className="flex items-center justify-between">
          <h2 className="card-title">Basic Information</h2>
          <ChevronDown className="h-5 w-5 shrink-0 text-base-content/40 transition-transform group-open:rotate-180" />
        </div>
      </summary>
      <div className="card-body pt-0">
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <form.Field name="first_name">
              {({ state, handleChange, handleBlur }) => (
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="first_name">
                    First Name *
                  </label>
                  <input
                    id="first_name"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                </fieldset>
              )}
            </form.Field>
            <form.Field name="last_name">
              {({ state, handleChange, handleBlur }) => (
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="last_name">
                    Last Name *
                  </label>
                  <input
                    id="last_name"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                </fieldset>
              )}
            </form.Field>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="email">
                Email
              </label>
              <input
                id="email"
                type="email"
                className="input input-bordered w-full bg-base-200"
                value={member.email ?? ""}
                disabled
              />
              <p className="mt-1 text-base-content/60 text-xs">This is your login email and cannot be changed here</p>
            </fieldset>
            <form.Field name="phone">
              {({ state, handleChange, handleBlur }) => (
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="phone">
                    Phone
                  </label>
                  <input
                    id="phone"
                    type="tel"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                </fieldset>
              )}
            </form.Field>
          </div>
          <form.Field name="playa_name">
            {({ state, handleChange, handleBlur }) => (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="playa_name">
                  Playa Name
                </label>
                <input
                  id="playa_name"
                  placeholder="Your playa name (optional)"
                  className="input input-bordered w-full"
                  maxLength={50}
                  value={state.value}
                  onChange={(e) => handleChange(e.target.value)}
                  onBlur={handleBlur}
                />
                <p className="mt-1 text-base-content/60 text-sm">Your on-playa alias, if you go by one</p>
              </fieldset>
            )}
          </form.Field>
          <form.Field name="directory_name_display">
            {({ state, handleChange, handleBlur }) => (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="directory_name_display">
                  Directory Display Name
                </label>
                <select
                  id="directory_name_display"
                  className="select select-bordered w-full"
                  value={state.value}
                  onChange={(e) => handleChange(e.target.value as "name" | "playa_name" | "both")}
                  onBlur={handleBlur}
                >
                  <option value="name">Real name only (First L.)</option>
                  <option value="playa_name">Playa name only</option>
                  <option value="both">Both (First L. + playa name)</option>
                </select>
                <p className="mt-1 text-base-content/60 text-sm">
                  Controls how your name appears in the camp directory
                </p>
              </fieldset>
            )}
          </form.Field>
          {isAdmin && (
            <form.Field name="admin_title">
              {({ state, handleChange, handleBlur }) => (
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="admin_title">
                    Title / Position *
                  </label>
                  <input
                    id="admin_title"
                    placeholder="e.g., Camp Lead, Infrastructure, Music"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                  <p className="mt-1 text-base-content/60 text-sm">
                    This will be displayed in the camp directory under your name
                  </p>
                </fieldset>
              )}
            </form.Field>
          )}
          <form.Field name="bio">
            {({ state, handleChange, handleBlur }) => (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="bio">
                  About Me
                </label>
                <textarea
                  id="bio"
                  rows={3}
                  maxLength={500}
                  placeholder="A short bio about yourself that other campers can see..."
                  className="textarea textarea-bordered w-full"
                  value={state.value}
                  onChange={(e) => handleChange(e.target.value)}
                  onBlur={handleBlur}
                />
                <p className="mt-1 text-right text-base-content/60 text-sm">
                  {state.value?.length || 0}/500 characters
                </p>
              </fieldset>
            )}
          </form.Field>
          <form.Field name="home_city">
            {({ state, handleChange, handleBlur }) => (
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="home_city">
                  Where are you from?
                </label>
                <input
                  id="home_city"
                  type="text"
                  placeholder="e.g., Los Angeles, CA"
                  className="input input-bordered w-full"
                  value={state.value}
                  onChange={(e) => handleChange(e.target.value)}
                  onBlur={handleBlur}
                />
                <p className="mt-1 text-base-content/60 text-sm">
                  Shown in the camp directory so campmates near you can connect
                </p>
              </fieldset>
            )}
          </form.Field>
          {/* Referrer Search */}
          <fieldset className="fieldset">
            <legend className="fieldset-legend">Who referred you to the camp?</legend>
            <p className="mb-2 text-base-content/60 text-sm">Optional - Help us track how our community grows</p>

            {referrer ? (
              <div className="flex items-center gap-2">
                <span className="badge badge-neutral badge-lg">Referred by {referrer.displayName}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="btn-circle"
                  onClick={() => {
                    setReferrer(null);
                    form.setFieldValue("referred_by_user_id", null);
                  }}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <label className="input input-bordered flex w-full items-center gap-2">
                  <Search className="h-4 w-4 text-base-content/60" />
                  <input
                    type="text"
                    placeholder="Search for a member..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="grow bg-transparent"
                  />
                  {isSearching && <span className="loading loading-spinner loading-xs" />}
                </label>

                {searchResults.length > 0 && (
                  <ul className="menu w-full rounded-box border border-base-300 bg-base-100">
                    {searchResults.map((result) => (
                      <li key={result.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setReferrer(result);
                            form.setFieldValue("referred_by_user_id", result.id);
                            setSearchQuery("");
                            setSearchResults([]);
                          }}
                        >
                          {result.displayName}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </fieldset>

          {(member.years_attended as number[] | null)?.length ? (
            <fieldset className="fieldset">
              <legend className="fieldset-legend">Years at camp</legend>
              <div className="flex flex-wrap gap-2">
                {[...(member.years_attended as number[])]
                  .sort((a, b) => b - a)
                  .map((year) => (
                    <span key={year} className="badge badge-primary badge-lg">
                      {year}
                    </span>
                  ))}
              </div>
            </fieldset>
          ) : null}
          <div className="space-y-2">
            <span className="fieldset-legend">Emergency Contact</span>
            <div className="grid gap-4 md:grid-cols-3">
              <form.Field name="emergency_contact_name">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend text-sm" htmlFor="emergency_contact_name">
                      Name
                    </label>
                    <input
                      id="emergency_contact_name"
                      placeholder="Contact name"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
              <form.Field name="emergency_contact_relationship">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend text-sm" htmlFor="emergency_contact_relationship">
                      Relationship
                    </label>
                    <input
                      id="emergency_contact_relationship"
                      placeholder="e.g., Mother, Partner"
                      className="input input-bordered w-full"
                      value={state.value}
                      onChange={(e) => handleChange(e.target.value)}
                      onBlur={handleBlur}
                    />
                  </fieldset>
                )}
              </form.Field>
              <form.Field name="emergency_contact_phone">
                {({ state, handleChange, handleBlur }) => (
                  <fieldset className="fieldset">
                    <label className="fieldset-legend text-sm" htmlFor="emergency_contact_phone">
                      Phone
                    </label>
                    <input
                      id="emergency_contact_phone"
                      type="tel"
                      placeholder="Phone number"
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
          <div className="grid gap-4 md:grid-cols-2">
            <form.Field name="birthday">
              {({ state, handleChange, handleBlur }) => (
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="birthday">
                    Birthday
                  </label>
                  <input
                    id="birthday"
                    type="date"
                    className="input input-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  />
                </fieldset>
              )}
            </form.Field>
            <form.Field name="tshirt_size">
              {({ state, handleChange, handleBlur }) => (
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="tshirt_size">
                    T-Shirt Size
                  </label>
                  <select
                    id="tshirt_size"
                    className="select select-bordered w-full"
                    value={state.value}
                    onChange={(e) => handleChange(e.target.value)}
                    onBlur={handleBlur}
                  >
                    <option value="">Select size</option>
                    {tshirtSizes.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </fieldset>
              )}
            </form.Field>
          </div>
        </div>
      </div>
    </details>
  );
}
