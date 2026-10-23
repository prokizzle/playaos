import type { ShelterType } from "@/lib/contracts/shelters";
import { SHELTER_TYPES } from "@/lib/contracts/shelters";

export const SHELTER_SLOT_LIMITS_KEY = "shelter_slot_limits_by_type";
export type ShelterSlotLimitStatus = "unconfigured" | "ok" | "near" | "at" | "over";

export function isShelterType(k: string): k is ShelterType {
  return (SHELTER_TYPES as readonly string[]).includes(k);
}

/** Parse camp_settings JSON value into non-negative integer limits per shelter type. */
export function parseShelterSlotLimitsJson(raw: string | null | undefined): Partial<Record<ShelterType, number>> {
  if (!raw?.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const out: Partial<Record<ShelterType, number>> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (!isShelterType(key)) continue;
      const n = typeof val === "number" ? val : typeof val === "string" && val.trim() !== "" ? Number(val) : Number.NaN;
      if (!Number.isFinite(n) || n < 0) continue;
      out[key] = Math.floor(n);
    }
    return out;
  } catch {
    return {};
  }
}

export function stringifyShelterSlotLimits(limits: Partial<Record<ShelterType, number>>): string {
  const sorted = Object.keys(limits)
    .filter(isShelterType)
    .sort()
    .reduce(
      (acc, k) => {
        const v = limits[k];
        if (v !== undefined && Number.isFinite(v) && v >= 0) acc[k] = Math.floor(v);
        return acc;
      },
      {} as Record<string, number>,
    );
  return JSON.stringify(sorted);
}

export function getShelterSlotLimitStatus(assigned: number, limit: number | undefined): ShelterSlotLimitStatus {
  const normalizedAssigned = Math.max(assigned, 0);
  if (limit === undefined) return "unconfigured";
  if (normalizedAssigned > limit) return "over";
  if (normalizedAssigned === limit) return "at";
  if (limit > 0 && normalizedAssigned >= Math.ceil(limit * 0.8)) return "near";
  return "ok";
}
