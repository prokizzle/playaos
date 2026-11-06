"use client";

import { type FormEvent, useState } from "react";

import {
  PROFILE_DIETARY_OPTIONS as dietaryOptions,
  toggleProfileDietary,
  PROFILE_TRANSPORT_OPTIONS as transportModeOptions,
  PROFILE_SHIRT_SIZES as tshirtSizes,
} from "@playaos/ui";

import type { RequiredProfileFields } from "./contracts";
import { useOnboardingNavigation as useRouter } from "./flow-context";

export interface ProfileGateActions {
  updateRequiredFields: (data: RequiredProfileFields) => Promise<{ success: boolean; error?: string }>;
}

interface ProfileGateProps {
  missingFields: string[];
  /**
   * How many profile fields the event asks for (the plan's requirement count). The gate plan
   * drops dietary and shirt size when the event does not ask for them. Defaults to all six.
   */
  totalFields?: number;
  profile: {
    first_name: string | null;
    last_name: string | null;
    phone: string | null;
    emergency_contact_name: string | null;
    emergency_contact_phone: string | null;
    dietary_restrictions: string[] | null;
    tshirt_size: string | null;
    transport_mode: string | null;
  };
  actions: ProfileGateActions;
}

export function ProfileGate({ profile, actions, missingFields, totalFields = 6 }: ProfileGateProps) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [firstName, setFirstName] = useState(profile.first_name ?? "");
  const [lastName, setLastName] = useState(profile.last_name ?? "");
  const [phone, setPhone] = useState(profile.phone ?? "");
  const [emergencyName, setEmergencyName] = useState(profile.emergency_contact_name ?? "");
  const [emergencyPhone, setEmergencyPhone] = useState(profile.emergency_contact_phone ?? "");
  const [dietary, setDietary] = useState<string[]>(profile.dietary_restrictions ?? []);
  const [tshirtSize, setTshirtSize] = useState(profile.tshirt_size ?? "");
  const [transportMode, setTransportMode] = useState(profile.transport_mode ?? "");

  const completedFields = totalFields - missingFields.length;

  function handleDietaryToggle(id: string) {
    setDietary((prev) => toggleProfileDietary(prev, id));
  }

  const showName = missingFields.includes("name");
  const showPhone = missingFields.includes("phone");
  const showEmergency = missingFields.includes("emergency_contact");
  const showDietary = missingFields.includes("dietary_restrictions");
  const showTshirt = missingFields.includes("tshirt_size");
  const showTransport = missingFields.includes("transport_mode");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    // Only the gate's own requirements reach the save. Dietary and shirt size are sent when this
    // gate shows them; otherwise the key is absent and the stored value (even null) is untouched.
    const result = await actions.updateRequiredFields({
      first_name: firstName,
      last_name: lastName,
      phone,
      emergency_contact_name: emergencyName,
      emergency_contact_phone: emergencyPhone,
      ...(showDietary ? { dietary_restrictions: dietary } : {}),
      ...(showTshirt ? { tshirt_size: tshirtSize } : {}),
      transport_mode: transportMode,
    });

    if (result.success) {
      setIsSubmitting(false);
      await router.refresh();
    } else {
      setError(result.error ?? "Failed to save. Please try again.");
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex items-center justify-center">
      <div className="w-full max-w-lg space-y-6">
        <div className="text-center">
          <h1 className="font-bold text-2xl">{router.titles.profile ?? "Complete Your Profile"}</h1>
          <p className="mt-2 text-base-content/60">
            {router.descriptions.profile ?? "We need a few more details before you can access the portal."}
          </p>
          <p className="mt-1 text-base-content/40 text-sm">
            {completedFields} of {totalFields} sections complete
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {showName && (
            <div className="grid grid-cols-2 gap-3">
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="first_name">
                  First Name
                </label>
                <input
                  id="first_name"
                  type="text"
                  required
                  className="input input-bordered w-full"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                />
              </fieldset>
              <fieldset className="fieldset">
                <label className="fieldset-legend" htmlFor="last_name">
                  Last Name
                </label>
                <input
                  id="last_name"
                  type="text"
                  required
                  className="input input-bordered w-full"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                />
              </fieldset>
            </div>
          )}

          {showPhone && (
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="phone">
                Phone Number
              </label>
              <input
                id="phone"
                type="tel"
                required
                className="input input-bordered w-full"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </fieldset>
          )}

          {showEmergency && (
            <div className="space-y-3">
              <p className="font-medium text-sm">Emergency Contact</p>
              <div className="grid grid-cols-2 gap-3">
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="emergency_name">
                    Contact Name
                  </label>
                  <input
                    id="emergency_name"
                    type="text"
                    required
                    className="input input-bordered w-full"
                    value={emergencyName}
                    onChange={(e) => setEmergencyName(e.target.value)}
                  />
                </fieldset>
                <fieldset className="fieldset">
                  <label className="fieldset-legend" htmlFor="emergency_phone">
                    Contact Phone
                  </label>
                  <input
                    id="emergency_phone"
                    type="tel"
                    required
                    className="input input-bordered w-full"
                    value={emergencyPhone}
                    onChange={(e) => setEmergencyPhone(e.target.value)}
                  />
                </fieldset>
              </div>
            </div>
          )}

          {showDietary && (
            <fieldset className="fieldset">
              <legend className="fieldset-legend">Dietary Restrictions</legend>
              <div className="grid grid-cols-2 gap-2">
                {dietaryOptions.map((opt) => (
                  <label key={opt.id} className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm"
                      checked={dietary.includes(opt.id)}
                      onChange={() => handleDietaryToggle(opt.id)}
                    />
                    <span className="text-sm">{opt.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {showTshirt && (
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="tshirt_size">
                T-Shirt Size
              </label>
              <select
                id="tshirt_size"
                required
                className="select select-bordered w-full"
                value={tshirtSize}
                onChange={(e) => setTshirtSize(e.target.value)}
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

          {showTransport && (
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="transport_mode">
                How are you getting to the playa?
              </label>
              <select
                id="transport_mode"
                required
                className="select select-bordered w-full"
                value={transportMode}
                onChange={(e) => setTransportMode(e.target.value)}
              >
                <option value="">Select transport</option>
                {transportModeOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </fieldset>
          )}

          {error && (
            <div className="alert alert-error text-sm">
              <span>{error}</span>
            </div>
          )}

          <button type="submit" disabled={isSubmitting} className="btn btn-primary w-full">
            {isSubmitting ? <span className="loading loading-spinner" /> : "Save & Continue"}
          </button>
        </form>
      </div>
    </div>
  );
}
