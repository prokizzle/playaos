import { describe, expect, it } from "vitest";

import { isReservedOrgName } from "./org-name";

describe("isReservedOrgName", () => {
  it.each([
    "PlayaOS",
    "playaos",
    "Playa OS",
    "  Playa-OS  ",
    "playa_os",
    "P.l.a.y.a.O.S",
    "PlayaOS Support",
    "The PlayaOS Team",
    "Playa OS™",
    "PlayaOS2",
    "Playa 0S",
    "P1ayaOS",
    "PIayaOS",
    "Pláyaös",
    "ＰｌａｙａＯＳ",
    "Pl\u0430ya\u041eS",
    "Playa\u200bOS",
  ])("rejects %j", (name) => {
    expect(isReservedOrgName(name)).toBe(true);
  });

  it.each([
    "Example Camp",
    "Playa",
    "Playa Oasis",
    "Playa Oscar",
    "Playa Osprey Collective",
    "Display A OS",
    "Operating System Camp",
    "Кемп",
    "🔥",
    "",
  ])("allows %j", (name) => {
    expect(isReservedOrgName(name)).toBe(false);
  });
});
