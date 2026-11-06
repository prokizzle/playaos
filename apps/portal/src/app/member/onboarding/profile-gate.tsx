"use client";

import { type FormEvent, useState } from "react";

import Image from "next/image";
import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import { dietaryOptions, toggleDietaryRestriction } from "../profile/profile-transforms";
import type { RequiredProfileFields } from "./actions";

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
  requireTransportMode: boolean;
  /** False when the event has no kitchen; the dietary question is not asked. */
  requireDietary?: boolean;
  /** False when the event has no camp logistics; the shirt-size question is not asked. */
  requireTshirtSize?: boolean;
  eventName?: string;
  actions: ProfileGateActions;
  logoSrc?: string;
}

type MissingField = "name" | "phone" | "emergency_contact" | "dietary_restrictions" | "tshirt_size" | "transport_mode";

interface RequiredFieldFlags {
  transportMode: boolean;
  dietary: boolean;
  tshirtSize: boolean;
}

function getMissingFields(profile: ProfileGateProps["profile"], required: RequiredFieldFlags): MissingField[] {
  const missing: MissingField[] = [];
  if (!profile.first_name || !profile.last_name) missing.push("name");
  if (!profile.phone) missing.push("phone");
  if (!profile.emergency_contact_name || !profile.emergency_contact_phone) missing.push("emergency_contact");
  if (required.dietary && (!profile.dietary_restrictions || profile.dietary_restrictions.length === 0)) {
    missing.push("dietary_restrictions");
  }
  if (required.tshirtSize && !profile.tshirt_size) missing.push("tshirt_size");
  if (required.transportMode && !profile.transport_mode) missing.push("transport_mode");
  return missing;
}

export function ProfileGate({
  profile,
  actions,
  logoSrc,
  requireTransportMode,
  requireDietary = true,
  requireTshirtSize = true,
  eventName,
}: ProfileGateProps) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const required = { transportMode: requireTransportMode, dietary: requireDietary, tshirtSize: requireTshirtSize };
  const missingFields = getMissingFields(profile, required);

  const [firstName, setFirstName] = useState(profile.first_name ?? "");
  const [lastName, setLastName] = useState(profile.last_name ?? "");
  const [phone, setPhone] = useState(profile.phone ?? "");
  const [emergencyName, setEmergencyName] = useState(profile.emergency_contact_name ?? "");
  const [emergencyPhone, setEmergencyPhone] = useState(profile.emergency_contact_phone ?? "");
  const [dietary, setDietary] = useState<string[]>(profile.dietary_restrictions ?? []);
  const [tshirtSize, setTshirtSize] = useState(profile.tshirt_size ?? "");
  const [transportMode, setTransportMode] = useState(profile.transport_mode ?? "");

  const totalFields = 3 + Object.values(required).filter(Boolean).length;
  const completedFields = totalFields - missingFields.length;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    if (showDietary && dietary.length === 0) {
      setError("Please select at least one dietary option.");
      setIsSubmitting(false);
      return;
    }

    const result = await actions.updateRequiredFields({
      first_name: firstName,
      last_name: lastName,
      phone,
      emergency_contact_name: emergencyName,
      emergency_contact_phone: emergencyPhone,
      // Fields this event does not ask for are left out, so the save never touches them.
      dietary_restrictions: requireDietary ? dietary : undefined,
      tshirt_size: requireTshirtSize ? tshirtSize : undefined,
      transport_mode: transportMode,
    });

    if (result.success) {
      router.refresh();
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
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="w-full max-w-lg space-y-6">
        <div className="text-center">
          <div className="mb-4 flex justify-center">
            <Image
              src={logoSrc ?? "/logo-nav.png"}
              alt=""
              width={1024}
              height={1095}
              className="fade-in slide-in-from-bottom-4 h-40 w-40 animate-in object-contain duration-500 sm:h-52 sm:w-52"
            />
          </div>
          <h1 className="font-bold text-2xl">Complete Your Profile</h1>
          <p className="mt-2 text-base-content/60">We need a few more details before you can access the portal.</p>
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
                      onChange={() => {
                        setDietary((prev) => toggleDietaryRestriction(prev, opt.id, !prev.includes(opt.id)));
                        setError((prev) => (prev === "Please select at least one dietary option." ? null : prev));
                      }}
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
                How are you getting to {eventName ?? "the event"}?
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
            <div role="alert" className="alert alert-error text-sm">
              <span>{error}</span>
            </div>
          )}

          <Button
            type="submit"
            variant="primary"
            className="w-full"
            loading={isSubmitting}
            loadingLabel={
              <>
                <span className="loading loading-spinner" />
                Saving…
              </>
            }
          >
            Save & Continue
          </Button>
        </form>
      </div>
    </div>
  );
}
