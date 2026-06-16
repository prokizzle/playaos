export const DUES_SECTIONS_CONTENT_KEY = "dues_page_sections";

export interface DuesSectionFlags {
  rvNote: boolean;
  partnerNote: boolean;
  checkoutHelp: boolean;
  financialAssistance: boolean;
}

export const DUES_SECTION_DEFAULTS: DuesSectionFlags = {
  rvNote: true,
  partnerNote: true,
  checkoutHelp: true,
  financialAssistance: true,
};

/**
 * Coerce a stored (possibly partial/missing) org_content value into a full
 * DuesSectionFlags object. Missing/non-boolean keys default to true so an
 * org that never configured sections keeps showing every section.
 */
export function resolveDuesSectionFlags(raw: unknown): DuesSectionFlags {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const pick = (k: keyof DuesSectionFlags): boolean => (typeof obj[k] === "boolean" ? (obj[k] as boolean) : true);
  return {
    rvNote: pick("rvNote"),
    partnerNote: pick("partnerNote"),
    checkoutHelp: pick("checkoutHelp"),
    financialAssistance: pick("financialAssistance"),
  };
}
