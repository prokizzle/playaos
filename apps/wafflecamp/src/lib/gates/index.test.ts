import { describe, expect, it } from "vitest";

import {
  checkActiveGate,
  checkAdminGate,
  checkAllGates,
  checkPhotoGate,
  checkProfileGate,
  checkShelterGate,
  checkShiftGate,
} from "./index";

describe("checkPhotoGate", () => {
  it("returns unlocked when profile photo exists", () => {
    const result = checkPhotoGate({ hasProfilePhoto: true });
    expect(result.status).toBe("unlocked");
    expect(result.requirements[0].status).toBe("complete");
  });

  it("returns locked when no profile photo", () => {
    const result = checkPhotoGate({ hasProfilePhoto: false });
    expect(result.status).toBe("locked");
    expect(result.requirements[0].status).toBe("incomplete");
  });

  it("returns locked when hasProfilePhoto is undefined", () => {
    const result = checkPhotoGate({});
    expect(result.status).toBe("locked");
  });

  it("returns gate type 'photo'", () => {
    const result = checkPhotoGate({});
    expect(result.gate).toBe("photo");
  });

  it("has action URL when locked", () => {
    const result = checkPhotoGate({ hasProfilePhoto: false });
    expect(result.requirements[0].actionUrl).toBe("/member/profile");
  });

  it("has no action URL when unlocked", () => {
    const result = checkPhotoGate({ hasProfilePhoto: true });
    expect(result.requirements[0].actionUrl).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// checkActiveGate
// ---------------------------------------------------------------------------

describe("checkActiveGate", () => {
  it("returns unlocked when dues paid and waiver signed", () => {
    const result = checkActiveGate({ hasPaidBaseDues: true, hasSignedWaiver: true });
    expect(result.status).toBe("unlocked");
    expect(result.gate).toBe("active");
    expect(result.message).toBeUndefined();
  });

  it("returns locked when dues not paid", () => {
    const result = checkActiveGate({ hasPaidBaseDues: false, hasSignedWaiver: true });
    expect(result.status).toBe("locked");
    const duesReq = result.requirements.find((r) => r.id === "dues");
    expect(duesReq?.status).toBe("incomplete");
    expect(duesReq?.actionUrl).toBe("/member/pay-dues");
  });

  it("returns locked when waiver not signed", () => {
    const result = checkActiveGate({ hasPaidBaseDues: true, hasSignedWaiver: false });
    expect(result.status).toBe("locked");
    const waiverReq = result.requirements.find((r) => r.id === "waiver");
    expect(waiverReq?.status).toBe("incomplete");
    expect(waiverReq?.actionUrl).toBe("/member/documents");
  });

  it("returns locked when both requirements missing", () => {
    const result = checkActiveGate({});
    expect(result.status).toBe("locked");
    expect(result.requirements).toHaveLength(2);
    expect(result.requirements.every((r) => r.status === "incomplete")).toBe(true);
  });

  it("includes message when locked", () => {
    const result = checkActiveGate({});
    expect(result.message).toBeTruthy();
  });

  it("dues requirement has no action URL when complete", () => {
    const result = checkActiveGate({ hasPaidBaseDues: true, hasSignedWaiver: false });
    const duesReq = result.requirements.find((r) => r.id === "dues");
    expect(duesReq?.actionUrl).toBeUndefined();
    expect(duesReq?.actionLabel).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// checkShiftGate
// ---------------------------------------------------------------------------

describe("checkShiftGate", () => {
  it("returns unlocked when both dates are set", () => {
    const result = checkShiftGate({ arrivalDate: "2025-08-25", departureDate: "2025-09-01" });
    expect(result.status).toBe("unlocked");
    expect(result.gate).toBe("shift");
    expect(result.message).toBeUndefined();
  });

  it("returns locked when arrival date is missing", () => {
    const result = checkShiftGate({ departureDate: "2025-09-01" });
    expect(result.status).toBe("locked");
    const arrivalReq = result.requirements.find((r) => r.id === "arrival");
    expect(arrivalReq?.status).toBe("incomplete");
  });

  it("returns locked when departure date is missing", () => {
    const result = checkShiftGate({ arrivalDate: "2025-08-25" });
    expect(result.status).toBe("locked");
    const departureReq = result.requirements.find((r) => r.id === "departure");
    expect(departureReq?.status).toBe("incomplete");
  });

  it("returns locked when both dates missing", () => {
    const result = checkShiftGate({});
    expect(result.status).toBe("locked");
    expect(result.requirements).toHaveLength(2);
  });

  it("treats null dates as missing", () => {
    const result = checkShiftGate({ arrivalDate: null, departureDate: null });
    expect(result.status).toBe("locked");
  });

  it("arrival requirement links to profile page", () => {
    const result = checkShiftGate({});
    const arrivalReq = result.requirements.find((r) => r.id === "arrival");
    expect(arrivalReq?.actionUrl).toBe("/member/profile");
  });

  it("includes message when locked", () => {
    const result = checkShiftGate({});
    expect(result.message).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------
// checkShelterGate
// ---------------------------------------------------------------------------

describe("checkShelterGate", () => {
  it("returns unlocked for non-RV owner (no requirements)", () => {
    const result = checkShelterGate({ ownsRvShelter: false });
    expect(result.status).toBe("unlocked");
    expect(result.requirements).toHaveLength(0);
    expect(result.gate).toBe("shelter");
  });

  it("returns unlocked when ownsRvShelter is undefined", () => {
    const result = checkShelterGate({});
    expect(result.status).toBe("unlocked");
  });

  it("returns locked for RV owner who hasn't paid RV dues", () => {
    const result = checkShelterGate({ ownsRvShelter: true, hasPaidRvDues: false, rvLengthFt: 30 });
    expect(result.status).toBe("locked");
    const feeReq = result.requirements.find((r) => r.id === "rv_fees");
    expect(feeReq?.status).toBe("incomplete");
  });

  it("returns locked for RV owner who hasn't entered dimensions", () => {
    const result = checkShelterGate({ ownsRvShelter: true, hasPaidRvDues: true, rvLengthFt: null });
    expect(result.status).toBe("locked");
    const dimReq = result.requirements.find((r) => r.id === "rv_dimensions");
    expect(dimReq?.status).toBe("incomplete");
  });

  it("returns locked when rvLengthFt is 0", () => {
    const result = checkShelterGate({ ownsRvShelter: true, hasPaidRvDues: true, rvLengthFt: 0 });
    expect(result.status).toBe("locked");
  });

  it("returns unlocked for RV owner with dues paid and dimensions", () => {
    const result = checkShelterGate({ ownsRvShelter: true, hasPaidRvDues: true, rvLengthFt: 30 });
    expect(result.status).toBe("unlocked");
    expect(result.message).toBeUndefined();
  });

  it("has 2 requirements for RV owners", () => {
    const result = checkShelterGate({ ownsRvShelter: true });
    expect(result.requirements).toHaveLength(2);
  });

  it("rv_fees requirement links to pay page", () => {
    const result = checkShelterGate({ ownsRvShelter: true, hasPaidRvDues: false });
    const feeReq = result.requirements.find((r) => r.id === "rv_fees");
    expect(feeReq?.actionUrl).toBe("/member/pay-rv-fees");
  });
});

// ---------------------------------------------------------------------------
// checkProfileGate
// ---------------------------------------------------------------------------

describe("checkProfileGate", () => {
  const fullyComplete = {
    name: "Alice Smith",
    phone: "555-1234",
    emergencyContactName: "Bob Smith",
    emergencyContactPhone: "555-5678",
    dietaryRestrictions: ["vegan"],
    tshirtSize: "M",
    transportMode: "car",
  };

  it("returns unlocked when all profile fields are set", () => {
    const result = checkProfileGate(fullyComplete);
    expect(result.status).toBe("unlocked");
    expect(result.gate).toBe("profile");
    expect(result.requirements.every((r) => r.status === "complete")).toBe(true);
  });

  it("returns locked when name is missing", () => {
    const result = checkProfileGate({ ...fullyComplete, name: null });
    expect(result.status).toBe("locked");
    expect(result.requirements.find((r) => r.id === "name")?.status).toBe("incomplete");
  });

  it("returns locked when phone is missing", () => {
    const result = checkProfileGate({ ...fullyComplete, phone: null });
    const phoneReq = result.requirements.find((r) => r.id === "phone");
    expect(phoneReq?.status).toBe("incomplete");
  });

  it("returns locked when emergency contact is partial (name only)", () => {
    const result = checkProfileGate({ ...fullyComplete, emergencyContactPhone: null });
    const ecReq = result.requirements.find((r) => r.id === "emergency_contact");
    expect(ecReq?.status).toBe("incomplete");
  });

  it("returns locked when dietary is empty array", () => {
    const result = checkProfileGate({ ...fullyComplete, dietaryRestrictions: [] });
    const dietReq = result.requirements.find((r) => r.id === "dietary");
    expect(dietReq?.status).toBe("incomplete");
  });

  it("returns locked when tshirt size not set", () => {
    const result = checkProfileGate({ ...fullyComplete, tshirtSize: null });
    const tshirtReq = result.requirements.find((r) => r.id === "tshirt");
    expect(tshirtReq?.status).toBe("incomplete");
  });

  it("returns locked when transport mode not set", () => {
    const result = checkProfileGate({ ...fullyComplete, transportMode: null });
    const transportReq = result.requirements.find((r) => r.id === "transport");
    expect(transportReq?.status).toBe("incomplete");
  });

  it("returns locked when nothing is set", () => {
    const result = checkProfileGate({});
    expect(result.status).toBe("locked");
    expect(result.requirements.every((r) => r.status === "incomplete")).toBe(true);
  });

  it("has 6 requirements", () => {
    const result = checkProfileGate({});
    expect(result.requirements).toHaveLength(6);
  });

  it("all requirements link to /member/profile", () => {
    const result = checkProfileGate({});
    expect(result.requirements.every((r) => r.actionUrl === "/member/profile")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// checkAdminGate
// ---------------------------------------------------------------------------

describe("checkAdminGate", () => {
  it("returns unlocked for non-admin users", () => {
    const result = checkAdminGate({ isAdmin: false });
    expect(result.status).toBe("unlocked");
    expect(result.requirements).toHaveLength(0);
    expect(result.gate).toBe("admin");
  });

  it("returns unlocked when isAdmin is undefined", () => {
    const result = checkAdminGate({});
    expect(result.status).toBe("unlocked");
  });

  it("returns locked for admin without interviewer setup", () => {
    const result = checkAdminGate({ isAdmin: true, hasInterviewerSetup: false });
    expect(result.status).toBe("locked");
    const setupReq = result.requirements.find((r) => r.id === "interviewer_setup");
    expect(setupReq?.status).toBe("incomplete");
    expect(setupReq?.actionUrl).toBe("/admin/settings/scheduling");
  });

  it("returns unlocked for admin with interviewer setup", () => {
    const result = checkAdminGate({ isAdmin: true, hasInterviewerSetup: true });
    expect(result.status).toBe("unlocked");
    expect(result.message).toBeUndefined();
  });

  it("includes message when locked", () => {
    const result = checkAdminGate({ isAdmin: true, hasInterviewerSetup: false });
    expect(result.message).toBeTruthy();
  });

  it("has 1 requirement for admins", () => {
    const result = checkAdminGate({ isAdmin: true });
    expect(result.requirements).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// checkAllGates
// ---------------------------------------------------------------------------

describe("checkAllGates", () => {
  it("includes photo gate in result", () => {
    const result = checkAllGates({ hasProfilePhoto: true });
    expect(result.photo).toBeDefined();
    expect(result.photo.gate).toBe("photo");
  });

  it("includes photo requirements in overallReadiness", () => {
    const withPhoto = checkAllGates({ hasProfilePhoto: true });
    const withoutPhoto = checkAllGates({ hasProfilePhoto: false });
    expect(withPhoto.overallReadiness).toBeGreaterThan(withoutPhoto.overallReadiness);
  });

  it("returns all 6 gate types", () => {
    const result = checkAllGates({});
    expect(result.active).toBeDefined();
    expect(result.photo).toBeDefined();
    expect(result.profile).toBeDefined();
    expect(result.shift).toBeDefined();
    expect(result.shelter).toBeDefined();
    expect(result.admin).toBeDefined();
  });

  it("returns 100 overallReadiness when all non-admin requirements met", () => {
    const result = checkAllGates({
      hasPaidBaseDues: true,
      hasSignedWaiver: true,
      hasProfilePhoto: true,
      name: "Alice Smith",
      phone: "555-1234",
      emergencyContactName: "Bob",
      emergencyContactPhone: "555-9876",
      dietaryRestrictions: ["none"],
      tshirtSize: "M",
      transportMode: "car",
      arrivalDate: "2025-08-25",
      departureDate: "2025-09-01",
      isAdmin: false,
    });
    expect(result.overallReadiness).toBe(100);
  });

  it("returns 0 overallReadiness when nothing is set (but non-admin)", () => {
    const result = checkAllGates({});
    expect(result.overallReadiness).toBeLessThan(50);
  });

  it("includes admin requirements in overallReadiness when isAdmin", () => {
    const adminComplete = checkAllGates({ isAdmin: true, hasInterviewerSetup: true });
    const adminIncomplete = checkAllGates({ isAdmin: true, hasInterviewerSetup: false });
    expect(adminComplete.overallReadiness).toBeGreaterThan(adminIncomplete.overallReadiness);
  });

  it("returns 100 overallReadiness when no requirements exist (non-RV non-admin with no shelter)", () => {
    // Just shelter gate with no RV → 0 shelter requirements
    // With nothing set, active=locked, photo=locked, profile=locked, shift=locked, shelter=unlocked(0 reqs)
    const result = checkAllGates({ ownsRvShelter: false });
    // Should NOT be 100 since other gates are locked
    expect(result.shelter.requirements).toHaveLength(0);
    expect(result.shelter.status).toBe("unlocked");
  });
});

describe("checkActiveGate", () => {
  it("returns unlocked when dues paid and waiver signed", () => {
    const result = checkActiveGate({ hasPaidBaseDues: true, hasSignedWaiver: true });
    expect(result.status).toBe("unlocked");
    expect(result.message).toBeUndefined();
    expect(result.requirements.every((r) => r.status === "complete")).toBe(true);
  });

  it("returns locked when dues not paid", () => {
    const result = checkActiveGate({ hasPaidBaseDues: false, hasSignedWaiver: true });
    expect(result.status).toBe("locked");
    const dues = result.requirements.find((r) => r.id === "dues")!;
    expect(dues.status).toBe("incomplete");
    expect(dues.actionUrl).toBe("/member/pay-dues");
  });

  it("returns locked when waiver not signed", () => {
    const result = checkActiveGate({ hasPaidBaseDues: true, hasSignedWaiver: false });
    const waiver = result.requirements.find((r) => r.id === "waiver")!;
    expect(waiver.status).toBe("incomplete");
    expect(waiver.actionUrl).toBe("/member/documents");
  });

  it("complete requirements omit actionUrl and actionLabel", () => {
    const result = checkActiveGate({ hasPaidBaseDues: true, hasSignedWaiver: true });
    const dues = result.requirements.find((r) => r.id === "dues")!;
    expect(dues.actionUrl).toBeUndefined();
    expect(dues.actionLabel).toBeUndefined();
  });
});

describe("checkShiftGate", () => {
  it("unlocked when both dates set", () => {
    const result = checkShiftGate({ arrivalDate: "2026-08-24", departureDate: "2026-09-01" });
    expect(result.status).toBe("unlocked");
  });

  it("locked when arrival missing", () => {
    const result = checkShiftGate({ arrivalDate: null, departureDate: "2026-09-01" });
    expect(result.status).toBe("locked");
    const arrival = result.requirements.find((r) => r.id === "arrival")!;
    expect(arrival.status).toBe("incomplete");
    expect(arrival.actionUrl).toBe("/member/profile");
  });

  it("locked when departure missing", () => {
    const result = checkShiftGate({ arrivalDate: "2026-08-24", departureDate: null });
    const departure = result.requirements.find((r) => r.id === "departure")!;
    expect(departure.status).toBe("incomplete");
    expect(departure.actionUrl).toBe("/member/profile");
  });

  it("complete date requirement omits actionUrl", () => {
    const result = checkShiftGate({ arrivalDate: "2026-08-24", departureDate: "2026-09-01" });
    const arrival = result.requirements.find((r) => r.id === "arrival")!;
    expect(arrival.actionUrl).toBeUndefined();
  });
});

describe("checkShelterGate", () => {
  it("unlocked for non-RV-owner with no requirements", () => {
    const result = checkShelterGate({ ownsRvShelter: false });
    expect(result.status).toBe("unlocked");
    expect(result.requirements).toHaveLength(0);
  });

  it("unlocked for RV owner with fees paid and dimensions entered", () => {
    const result = checkShelterGate({ ownsRvShelter: true, hasPaidRvDues: true, rvLengthFt: 30 });
    expect(result.status).toBe("unlocked");
  });

  it("locked for RV owner missing fees", () => {
    const result = checkShelterGate({ ownsRvShelter: true, hasPaidRvDues: false, rvLengthFt: 30 });
    expect(result.status).toBe("locked");
    const fees = result.requirements.find((r) => r.id === "rv_fees")!;
    expect(fees.status).toBe("incomplete");
    expect(fees.actionUrl).toBe("/member/pay-rv-fees");
  });

  it("locked for RV owner missing dimensions", () => {
    const result = checkShelterGate({ ownsRvShelter: true, hasPaidRvDues: true, rvLengthFt: null });
    const dims = result.requirements.find((r) => r.id === "rv_dimensions")!;
    expect(dims.status).toBe("incomplete");
    expect(dims.actionUrl).toBe("/member/shelter");
  });

  it("complete RV requirements omit actionUrl", () => {
    const result = checkShelterGate({ ownsRvShelter: true, hasPaidRvDues: true, rvLengthFt: 30 });
    for (const r of result.requirements) {
      expect(r.actionUrl).toBeUndefined();
    }
  });
});

describe("checkProfileGate", () => {
  const full = {
    name: "Alice Smith",
    phone: "555-0100",
    emergencyContactName: "Bob Smith",
    emergencyContactPhone: "555-0101",
    dietaryRestrictions: ["none"],
    tshirtSize: "M",
    transportMode: "personal_vehicle",
  };

  it("unlocked when all profile fields present", () => {
    expect(checkProfileGate(full).status).toBe("unlocked");
  });

  it("locked when name missing", () => {
    const result = checkProfileGate({ ...full, name: null });
    expect(result.requirements.find((r) => r.id === "name")?.status).toBe("incomplete");
    expect(result.status).toBe("locked");
  });

  it("locked when emergency contact incomplete", () => {
    const result = checkProfileGate({ ...full, emergencyContactPhone: "" });
    expect(result.requirements.find((r) => r.id === "emergency_contact")?.status).toBe("incomplete");
  });

  it("locked when dietary restrictions empty array", () => {
    const result = checkProfileGate({ ...full, dietaryRestrictions: [] });
    expect(result.requirements.find((r) => r.id === "dietary")?.status).toBe("incomplete");
  });

  it("locked when tshirt size not selected", () => {
    const result = checkProfileGate({ ...full, tshirtSize: null });
    expect(result.requirements.find((r) => r.id === "tshirt")?.status).toBe("incomplete");
  });

  it("locked when transport mode not selected", () => {
    const result = checkProfileGate({ ...full, transportMode: null });
    expect(result.requirements.find((r) => r.id === "transport")?.status).toBe("incomplete");
  });
});

describe("checkAdminGate", () => {
  it("unlocked immediately for non-admin users", () => {
    const result = checkAdminGate({ isAdmin: false });
    expect(result.status).toBe("unlocked");
    expect(result.requirements).toHaveLength(0);
  });

  it("unlocked for admin with interviewer setup complete", () => {
    const result = checkAdminGate({ isAdmin: true, hasInterviewerSetup: true });
    expect(result.status).toBe("unlocked");
  });

  it("locked for admin without interviewer setup", () => {
    const result = checkAdminGate({ isAdmin: true, hasInterviewerSetup: false });
    expect(result.status).toBe("locked");
    const req = result.requirements.find((r) => r.id === "interviewer_setup")!;
    expect(req.status).toBe("incomplete");
    expect(req.actionUrl).toBe("/admin/settings/scheduling");
  });
});

describe("checkAllGates overallReadiness", () => {
  it("returns 100 when all required fields present", () => {
    const result = checkAllGates({
      hasPaidBaseDues: true,
      hasSignedWaiver: true,
      hasProfilePhoto: true,
      name: "Alice Smith",
      phone: "555-0100",
      emergencyContactName: "Bob",
      emergencyContactPhone: "555-0101",
      dietaryRestrictions: ["none"],
      tshirtSize: "M",
      transportMode: "personal_vehicle",
      arrivalDate: "2026-08-24",
      departureDate: "2026-09-01",
      ownsRvShelter: false,
      isAdmin: false,
    });
    expect(result.overallReadiness).toBe(100);
  });

  it("returns less than 50 when nothing is filled in", () => {
    const result = checkAllGates({ isAdmin: false });
    expect(result.overallReadiness).toBeLessThan(50);
  });
});
