"use client";

import type { JSX } from "react";

import { HelpCircle, Home, Truck, Users } from "lucide-react";

import { useOnboardingNavigation } from "../flow-context";
import type { ShelterPath } from "../shelter-wizard.types";

interface ShelterPathPickerProps {
  error: string | null;
  isSubmitting: boolean;
  onSelectPath: (path: ShelterPath) => void;
  onUndecided: () => void;
}

export function ShelterPathPicker({
  error,
  isSubmitting,
  onSelectPath,
  onUndecided,
}: ShelterPathPickerProps): JSX.Element {
  const navigation = useOnboardingNavigation();
  return (
    <div className="flex items-center justify-center">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <h1 className="font-bold text-2xl">{navigation.titles.shelter ?? "Your Shelter"}</h1>
          <p className="mt-2 text-base-content/60">
            {navigation.descriptions.shelter ?? "How are you planning to sleep at camp?"}
          </p>
        </div>

        {error && (
          <div className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            onClick={() => onSelectPath("tent")}
            className="btn btn-outline btn-lg w-full justify-start gap-4 text-left"
          >
            <Home className="h-6 w-6 shrink-0" />
            <span className="flex flex-col items-start">
              <span className="font-semibold">I'm bringing my own tent or shelter</span>
              <span className="font-normal text-sm opacity-70">Tent, shiftpod, van, or similar</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectPath("rv")}
            className="btn btn-outline btn-lg w-full justify-start gap-4 text-left"
          >
            <Truck className="h-6 w-6 shrink-0" />
            <span className="flex flex-col items-start">
              <span className="font-semibold">I'm bringing an RV or trailer</span>
              <span className="font-normal text-sm opacity-70">Motorhome, fifth-wheel, travel trailer, etc.</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectPath("join")}
            className="btn btn-outline btn-lg w-full justify-start gap-4 text-left"
          >
            <Users className="h-6 w-6 shrink-0" />
            <span className="flex flex-col items-start">
              <span className="font-semibold">I'm sharing with another camper</span>
              <span className="font-normal text-sm opacity-70">Find and request to join their shelter</span>
            </span>
          </button>

          <button
            type="button"
            onClick={onUndecided}
            disabled={isSubmitting}
            className="btn btn-ghost btn-lg w-full justify-start gap-4 text-left"
          >
            <HelpCircle className="h-6 w-6 shrink-0" />
            <span className="flex flex-col items-start">
              <span className="font-semibold">I haven't decided yet</span>
              <span className="font-normal text-sm opacity-70">You can set this up later from your profile</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
