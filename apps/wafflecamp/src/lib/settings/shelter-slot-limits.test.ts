import { describe, expect, it } from "vitest";

import {
  getShelterSlotLimitStatus,
  parseShelterSlotLimitsJson,
  stringifyShelterSlotLimits,
} from "./shelter-slot-limits";

describe("parseShelterSlotLimitsJson", () => {
  it("keeps valid shelter type limits and drops invalid entries", () => {
    expect(
      parseShelterSlotLimitsJson(
        JSON.stringify({
          rv: 20,
          tent: "50",
          shiftpod: 12.8,
          unknown: 99,
          trailer: -1,
          car: "not-a-number",
        }),
      ),
    ).toEqual({
      rv: 20,
      tent: 50,
      shiftpod: 12,
    });
  });

  it("returns an empty object for blank or invalid JSON", () => {
    expect(parseShelterSlotLimitsJson("")).toEqual({});
    expect(parseShelterSlotLimitsJson("not-json")).toEqual({});
    expect(parseShelterSlotLimitsJson("[]")).toEqual({});
  });
});

describe("stringifyShelterSlotLimits", () => {
  it("serializes valid limits in stable key order", () => {
    expect(stringifyShelterSlotLimits({ tent: 50, rv: 20, trailer: undefined, shiftpod: 12.8 })).toBe(
      '{"rv":20,"shiftpod":12,"tent":50}',
    );
  });
});

describe("getShelterSlotLimitStatus", () => {
  it.each([
    { assigned: 4, limit: undefined, expected: "unconfigured" },
    { assigned: 4, limit: 10, expected: "ok" },
    { assigned: 7, limit: 10, expected: "ok" },
    { assigned: 8, limit: 10, expected: "near" },
    { assigned: 10, limit: 10, expected: "at" },
    { assigned: 11, limit: 10, expected: "over" },
    { assigned: 0, limit: 0, expected: "at" },
    { assigned: 1, limit: 1, expected: "at" },
    { assigned: -1, limit: 10, expected: "ok" },
  ] as const)("returns $expected when assigned=$assigned and limit=$limit", ({ assigned, limit, expected }) => {
    expect(getShelterSlotLimitStatus(assigned, limit)).toBe(expected);
  });
});
