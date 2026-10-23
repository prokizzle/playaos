"use client";

import type { JSX } from "react";
import { useState } from "react";

import { Loader2, Sparkles } from "lucide-react";

import { SHELTER_NAME_PLACEHOLDERS } from "../shelter-wizard.constants";

interface ShelterNameInputProps {
  id: string;
  value: string;
  onChange: (name: string) => void;
  shelterType: string;
  firstName: string;
  disabled?: boolean;
}

export function ShelterNameInput({
  id,
  value,
  onChange,
  shelterType,
  firstName,
  disabled,
}: ShelterNameInputProps): JSX.Element {
  const [isGenerating, setIsGenerating] = useState(false);

  async function handleGenerate() {
    setIsGenerating(true);
    try {
      const res = await fetch("/api/member/shelter/generate-name", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shelterType, firstName }),
      });
      if (res.ok) {
        const { name } = await res.json();
        onChange(name);
      }
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <fieldset className="fieldset">
      <label className="fieldset-legend" htmlFor={id}>
        Name your home
      </label>
      <p className="mb-1 text-base-content/60 text-xs">Give your Burning Man home a nickname</p>
      <div className="flex gap-2">
        <input
          id={id}
          type="text"
          className={`input input-bordered flex-1 ${isGenerating ? "animate-pulse" : ""}`}
          placeholder={SHELTER_NAME_PLACEHOLDERS[shelterType] ?? "e.g., Camp Comfy"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled || isGenerating}
          required
        />
        <button
          type="button"
          onClick={handleGenerate}
          disabled={disabled || isGenerating}
          className="btn btn-ghost btn-sm self-end"
          aria-label="Generate a fun name"
          title="Generate a fun name"
        >
          {isGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          <span className="hidden sm:inline">Surprise me</span>
        </button>
      </div>
    </fieldset>
  );
}
