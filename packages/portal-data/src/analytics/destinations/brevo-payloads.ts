const BREVO_ATTRIBUTE_MAP: Record<string, string> = {
  hasPaidBaseDues: "HAS_PAID_BASE_DUES",
  hasPaidRvDues: "HAS_PAID_RV_DUES",
  ownsRvShelter: "OWNS_RV_SHELTER",
  shelterType: "SHELTER_TYPE",
  status: "STATUS",
  role: "ROLE",
  isAttendingThisYear: "IS_ATTENDING_THIS_YEAR",
  hasLoggedIn: "HAS_LOGGED_IN",
  ticketStatus: "TICKET_STATUS",
  isBuildWeek: "IS_BUILD_WEEK",
  attendingSummerCamp: "ATTENDING_SUMMER_CAMP",
  hasUnsignedDocuments: "HAS_UNSIGNED_DOCUMENTS",
};

type BrevoEventValue = string | number | boolean | Record<string, unknown> | unknown[];

export function toBrevoAttributes(traits: Record<string, unknown>): Record<string, string | number | boolean> {
  const attrs: Record<string, string | number | boolean> = {};
  for (const [traitKey, attrKey] of Object.entries(BREVO_ATTRIBUTE_MAP)) {
    const val = traits[traitKey];
    if (val != null && (typeof val === "string" || typeof val === "number" || typeof val === "boolean")) {
      attrs[attrKey] = val;
    }
  }
  return attrs;
}

export function toBrevoEventProperties(input: Record<string, unknown>): Record<string, BrevoEventValue> {
  const out: Record<string, BrevoEventValue> = {};
  for (const [key, value] of Object.entries(input)) {
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean" ||
      Array.isArray(value) ||
      (typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype)
    ) {
      out[key] = value as BrevoEventValue;
    }
  }
  return out;
}
