import { describe, expect, it } from "vitest";

import type { MemberReadiness } from "../gates/bulk";
import { REMINDER_TYPES } from "../settings/reminder-settings";
import {
  EXEMPT_REMINDER_TYPES,
  incompleteRequirementIds,
  isReadinessBound,
  READINESS_BOUND_REQUIREMENTS,
  readinessBoundMembers,
} from "./reminder-readiness-binding";

type Gate = MemberReadiness["gateResults"]["active"];
const gate = (name: Gate["gate"], incomplete: string[], complete: string[] = []): Gate => ({
  gate: name,
  status: incomplete.length ? "locked" : "unlocked",
  requirements: [
    ...incomplete.map((id) => ({ id, label: id, status: "incomplete" as const })),
    ...complete.map((id) => ({ id, label: id, status: "complete" as const })),
  ],
});

function member(id: string, incomplete: Partial<Record<Gate["gate"], string[]>>, percent = 50): MemberReadiness {
  return {
    id,
    name: id,
    email: `${id}@example.com`,
    role: "member",
    status: "active",
    readinessPercent: percent,
    gateResults: {
      active: gate(
        "active",
        incomplete.active ?? [],
        ["dues", "waiver"].filter((r) => !incomplete.active?.includes(r)),
      ),
      profile: gate("profile", incomplete.profile ?? []),
      shift: gate("shift", incomplete.shift ?? []),
      shelter: gate("shelter", incomplete.shelter ?? []),
      admin: gate("admin", incomplete.admin ?? []),
      overallReadiness: percent,
    } as MemberReadiness["gateResults"],
    onboarding: { whatsappJoined: false, meownualAcknowledged: false, bikeRentalInterest: null },
    eventRequirements: [],
    shelterSetupPending: false,
    outstandingItems: [],
  };
}

describe("reminder readiness binding (PLA-1227)", () => {
  it("classifies every reminder type as readiness-bound or a named exempt nudge", () => {
    const wholeTypeExempt = new Set(EXEMPT_REMINDER_TYPES.filter((e) => e.nudge === e.type).map((e) => e.type));
    for (const type of REMINDER_TYPES) {
      expect(isReadinessBound(type) || wholeTypeExempt.has(type), type).toBe(true);
      expect(isReadinessBound(type) && wholeTypeExempt.has(type), type).toBe(false);
    }
  });

  it("names each exempt nudge once, on a real reminder type, with a reason", () => {
    const names = EXEMPT_REMINDER_TYPES.map((e) => e.nudge);
    expect(new Set(names).size).toBe(names.length);
    for (const entry of EXEMPT_REMINDER_TYPES) {
      expect(REMINDER_TYPES).toContain(entry.type);
      expect(entry.reason.trim().length).toBeGreaterThan(0);
      // A partly exempt type keeps its bound name for the readiness chase.
      if (entry.nudge !== entry.type) expect(isReadinessBound(entry.type)).toBe(true);
    }
  });

  it("collects the incomplete requirement ids across every gate", () => {
    const m = member("p1", { active: ["dues"], profile: ["transport"] });
    expect([...incompleteRequirementIds(m)].sort()).toEqual(["dues", "transport"]);
  });

  it("binds each type to exactly the readiness members with one of its requirements incomplete", () => {
    const members = [
      member("unpaid", { active: ["dues"] }),
      member("rv", { active: ["rv_fees"] }),
      member("waiver", { active: ["waiver"] }),
      member("arrival", { profile: ["arrival"] }),
      member("ready", {}, 100),
    ];
    for (const [type, ids] of Object.entries(READINESS_BOUND_REQUIREMENTS)) {
      if (ids === null) continue;
      const expected = members.filter((m) => ids.some((id) => incompleteRequirementIds(m).has(id))).map((m) => m.id);
      expect(
        readinessBoundMembers(type as keyof typeof READINESS_BOUND_REQUIREMENTS, members).map((m) => m.id),
        type,
      ).toEqual(expected);
    }
    expect(readinessBoundMembers("payment", members).map((m) => m.id)).toEqual(["unpaid", "rv"]);
    expect(readinessBoundMembers("documents", members).map((m) => m.id)).toEqual(["waiver"]);
    expect(readinessBoundMembers("logistics_undecided", members).map((m) => m.id)).toEqual(["arrival"]);
  });

  it("binds onboarding to every member the report shows as not ready", () => {
    const members = [member("a", { profile: ["phone"] }, 80), member("b", {}, 100)];
    expect(readinessBoundMembers("onboarding", members).map((m) => m.id)).toEqual(["a"]);
  });
});
