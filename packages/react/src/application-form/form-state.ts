import type { CSSProperties } from "react";

import type { Commitment } from "@playaos/api-client";
import {
  type ApplicationFormData,
  step0Schema,
  step1Schema,
  step2Schema,
  step3Schema,
  step4Schema,
  step5Schema,
} from "@playaos/api-client/schemas";

import type { ApplicationFormTheme } from "./types.js";

export interface FormState {
  acknowledged_expectations: boolean;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  referral_code: string;
  socials: string;
  birthday: string;
  hometown: string;
  how_heard: string;
  burning_man_before: "yes" | "no" | "";
  burning_man_years: string;
  shelter_type: ApplicationFormData["shelter_type"] | "";
  shelter_mates: string;
  ticket_status: ApplicationFormData["ticket_status"] | "";
  build_available: boolean;
  build_skills: string;
  strike_available: boolean;
  strike_help: string;
  about_yourself: string;
  agrees_to_principles: boolean;
  /** commitmentId → value (integer or boolean per the commitment dataType). */
  commitments: Record<string, number | boolean>;
}

export const THEME_VARS: Record<keyof ApplicationFormTheme, string> = {
  primary: "--paf-primary",
  primaryContrast: "--paf-primary-contrast",
  fg: "--paf-fg",
  muted: "--paf-muted",
  bg: "--paf-bg",
  surface: "--paf-surface",
  border: "--paf-border",
  error: "--paf-error",
  radius: "--paf-radius",
  fontFamily: "--paf-font",
};

export function themeToStyle(theme: ApplicationFormTheme | undefined): CSSProperties {
  if (!theme) return {};
  const style: Record<string, string> = {};
  for (const key of Object.keys(theme) as (keyof ApplicationFormTheme)[]) {
    const value = theme[key];
    if (value != null) style[THEME_VARS[key]] = value;
  }
  return style as CSSProperties;
}

export function initialState(referralCode: string): FormState {
  return {
    acknowledged_expectations: false,
    first_name: "",
    last_name: "",
    email: "",
    phone: "",
    referral_code: referralCode,
    socials: "",
    birthday: "",
    hometown: "",
    how_heard: "",
    burning_man_before: "",
    burning_man_years: "",
    shelter_type: "",
    shelter_mates: "",
    ticket_status: "",
    build_available: false,
    build_skills: "",
    strike_available: false,
    strike_help: "",
    about_yourself: "",
    agrees_to_principles: false,
    commitments: {},
  };
}

export function defaultCommitmentValue(def: Commitment): number | boolean {
  return def.dataType === "boolean" ? false : (def.minValue ?? 0);
}

/** Bounds/type check for a single commitment value against its live definition. */
export function validateCommitment(def: Commitment, value: number | boolean | undefined): string | null {
  if (def.dataType === "integer") {
    if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
      return `${def.displayName} must be a whole number.`;
    }
    if (def.minValue !== null && value < def.minValue) return `${def.displayName} must be ${def.minValue} or more.`;
    if (def.maxValue !== null && value > def.maxValue) return `${def.displayName} must be ${def.maxValue} or less.`;
    return null;
  }
  if (typeof value !== "boolean") return `${def.displayName} must be selected.`;
  return null;
}

export const STEP_SCHEMAS = [step0Schema, step1Schema, step2Schema, step3Schema, step4Schema, step5Schema];
export const TOTAL_STEPS = STEP_SCHEMAS.length;

export const SHELTER_TYPES: { value: string; label: string }[] = [
  { value: "joining_rv", label: "I'm joining an existing RV/Trailer" },
  { value: "bringing_rv", label: "I'm bringing an RV/Trailer" },
  { value: "shiftpod_tent", label: "Shiftpod / Tent" },
  { value: "car", label: "Car" },
  { value: "truck", label: "Truck" },
  { value: "van", label: "Van" },
  { value: "unsure", label: "Unsure / Don't know yet" },
];

export const TICKET_OPTIONS: { value: string; label: string }[] = [
  { value: "looking", label: "I'm looking for a ticket" },
  { value: "have_ticket", label: "I have a ticket and I'm ready!" },
  { value: "unsure", label: "Unsure / Working on it" },
];
