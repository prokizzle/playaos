/**
 * The operator, and the product it operates (PLA-1049).
 *
 * Deliberately fixed constants, not environment or database lookups. These identify the
 * operator behind PlayaOS — they are the same on every deployment and for every camp, and a
 * privacy policy that could name a different controller depending on configuration would be
 * worse than useless.
 *
 * This is the counterpart to per-org identity: a camp's name lives in `organizations.name` and
 * is resolved with `getOrgBranding(orgId)` (see `./org-branding`). The distinction matters
 * because the marketing site at the apex `playaos.app` has NO tenant context at all — it is not
 * `{slug}.playaos.app` — so its legal pages describe the operator, never a camp.
 *
 * The predecessor to this file read `NEXT_PUBLIC_CAMP_NAME` for the publisher on `/privacy`,
 * which was the wrong source even when set.
 */

/**
 * The operator of the Service: an individual, not a company. Appears as the data controller in
 * the policies. The `COMPANY_` prefix is kept so existing imports stay stable.
 */
export const COMPANY_LEGAL_NAME = "Nick Prokesch";

/** The product name. What users call the thing; distinct from who operates it. */
export const PRODUCT_NAME = "PlayaOS";

/**
 * Governing law and venue for the Terms — the operator's home state.
 *
 * Rendered as "the State of {COMPANY_JURISDICTION}", so this holds the bare state name.
 */
export const COMPANY_JURISDICTION = "Texas";

/** Where privacy requests and legal notices go. */
export const PRIVACY_CONTACT_PATH = "/support";

/**
 * The date the policies last changed materially. Displayed on both documents; bump it when the
 * substance changes, not when wording is tidied.
 */
export const POLICY_LAST_UPDATED = "2026-08-06";
