"use client";

import { type FormEvent, useState } from "react";

import type { RequiredProfileFields } from "./contracts";
import { useOnboardingNavigation as useRouter } from "./flow-context";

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

const tshirtSizes = ["XS", "S", "M", "L", "XL", "2XL", "3XL"];

const transportModeOptions = [
  { value: "personal_vehicle", label: "Driving (personal vehicle)" },
  { value: "rv", label: "Driving (RV)" },
  { value: "rideshare", label: "Carpool / Rideshare" },
  { value: "burner_bus", label: "Burner Bus" },
  { value: "burner_air", label: "Burner Air (charter flight)" },
  { value: "private_plane", label: "Private Plane" },
  { value: "other", label: "Other" },
];

export interface ProfileGateActions {
  updateRequiredFields: (data: RequiredProfileFields) => Promise<{ success: boolean; error?: string }>;
}

interface ProfileGateProps {
  missingFields: string[];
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

export function ProfileGate({ profile, actions, missingFields }: ProfileGateProps) {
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

  const totalFields = 6;
  const completedFields = totalFields - missingFields.length;

  function handleDietaryToggle(id: string) {
    setDietary((prev) => {
      if (id === "none") return ["none"];
      const without = prev.filter((d) => d !== "none");
      return without.includes(id) ? without.filter((d) => d !== id) : [...without, id];
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    const result = await actions.updateRequiredFields({
      first_name: firstName,
      last_name: lastName,
      phone,
      emergency_contact_name: emergencyName,
      emergency_contact_phone: emergencyPhone,
      dietary_restrictions: dietary,
      tshirt_size: tshirtSize,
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

  const showName = missingFields.includes("name");
  const showPhone = missingFields.includes("phone");
  const showEmergency = missingFields.includes("emergency_contact");
  const showDietary = missingFields.includes("dietary_restrictions");
  const showTshirt = missingFields.includes("tshirt_size");
  const showTransport = missingFields.includes("transport_mode");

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
