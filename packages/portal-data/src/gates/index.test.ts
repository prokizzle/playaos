import { describe, expect, it } from "vitest";

import { checkActiveGate, checkAdminGate, checkAllGates, checkProfileGate, checkShelterGate } from "./index";

describe("checkAdminGate (PLA-1127)", () => {
  it("unlocks immediately for non-admin users", () => {
    const result = checkAdminGate({ isAdmin: false, adminTitle: null });

    expect(result).toEqual({
      gate: "admin",
      status: "unlocked",
      requirements: [],
    });
  });

  it("locks admins who are not assigned to a team", () => {
    const result = checkAdminGate({ isAdmin: true, adminTitle: null, hasInterviewerSetup: true });

    expect(result.status).toBe("locked");
    expect(result.requirements).toContainEqual(
      expect.objectContaining({
        id: "admin_title",
        label: "Assigned to an admin team",
        status: "incomplete",
        actionUrl: "/admin/settings/teams",
        actionLabel: "Assign to a team",
      }),
    );
  });

  it("treats whitespace-only team labels as unassigned", () => {
    const result = checkAdminGate({ isAdmin: true, adminTitle: "   ", hasInterviewerSetup: true });

    expect(result.requirements.find((r) => r.id === "admin_title")).toMatchObject({
      status: "incomplete",
      actionUrl: "/admin/settings/teams",
    });
  });

  it("omits the team requirement when no admin team exists to assign to", () => {
    const result = checkAdminGate({
      isAdmin: true,
      adminTitle: null,
      adminTeamsApplicable: false,
      hasInterviewerSetup: true,
    });

    expect(result.status).toBe("unlocked");
    expect(result.requirements.map((r) => r.id)).toEqual(["interviewer_setup"]);
  });

  it("unlocks when the admin has a team label and scheduling configured", () => {
    const result = checkAdminGate({
      isAdmin: true,
      adminTitle: "Kitchen Lead, Logistics",
      hasInterviewerSetup: true,
    });

    expect(result.status).toBe("unlocked");
    expect(result.requirements.every((r) => r.status === "complete")).toBe(true);
    expect(result.requirements.find((r) => r.id === "admin_title")).toMatchObject({
      actionUrl: undefined,
      actionLabel: undefined,
    });
  });
});

describe("checkShelterGate", () => {
  it("unlocks non-RV owners without RV requirements", () => {
    const result = checkShelterGate({ ownsRvShelter: false });

    expect(result.status).toBe("unlocked");
    expect(result.requirements).toHaveLength(0);
  });

  it("locks RV owners until fees and dimensions are complete", () => {
    const result = checkShelterGate({
      ownsRvShelter: true,
      hasPaidRvDues: false,
      rvLengthFt: null,
    });

    expect(result.status).toBe("locked");
    expect(result.requirements.map((r) => r.id)).toEqual(["rv_fees", "rv_dimensions"]);
  });
});

describe("checkProfileGate", () => {
  it("counts an explicit empty dietary array as complete", () => {
    const result = checkProfileGate({
      name: "Ada",
      phone: "555-0100",
      emergencyContactName: "Bob",
      emergencyContactPhone: "555-0101",
      dietaryRestrictions: [],
      tshirtSize: "M",
      transportMode: "drive",
    });

    expect(result.requirements.find((r) => r.id === "dietary")).toMatchObject({ status: "complete" });
    expect(result.status).toBe("unlocked");
  });

  const unanswered = {
    name: "Ada",
    phone: "555-0100",
    emergencyContactName: "Bob",
    emergencyContactPhone: "555-0101",
    dietaryRestrictions: null,
    tshirtSize: null,
    transportMode: "drive",
  };

  it("requires dietary and shirt size by default (annual view and camp events)", () => {
    const result = checkProfileGate(unanswered);
    expect(result.requirements.filter((r) => r.status === "incomplete").map((r) => r.id)).toEqual([
      "dietary",
      "tshirt",
    ]);
    expect(result.status).toBe("locked");
  });

  it("skips dietary and shirt size when the event does not ask for them", () => {
    const result = checkProfileGate({ ...unanswered, dietaryApplicable: false, tshirtSizeApplicable: false });
    expect(result.requirements.map((r) => r.id)).not.toEqual(expect.arrayContaining(["dietary"]));
    expect(result.requirements.map((r) => r.id)).not.toContain("tshirt");
    expect(result.status).toBe("unlocked");
  });
});

describe("checkActiveGate", () => {
  it("locks until dues and waiver are both complete", () => {
    const result = checkActiveGate({ hasPaidBaseDues: true, hasSignedWaiver: false });

    expect(result.status).toBe("locked");
    expect(result.requirements.find((r) => r.id === "waiver")).toMatchObject({ status: "incomplete" });
  });
});

describe("checkAllGates", () => {
  it("includes admin requirements in overall readiness for admins", () => {
    const result = checkAllGates({
      isAdmin: true,
      adminTitle: null,
      hasInterviewerSetup: false,
      hasPaidBaseDues: true,
      hasSignedWaiver: true,
      name: "Admin",
      phone: "555-0100",
      emergencyContactName: "Bob",
      emergencyContactPhone: "555-0101",
      dietaryRestrictions: [],
      tshirtSize: "M",
      transportMode: "drive",
      arrivalDate: "2026-08-24",
      departureDate: "2026-09-02",
    });

    expect(result.admin.status).toBe("locked");
    expect(result.overallReadiness).toBeLessThan(100);
  });
});
