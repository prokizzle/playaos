/**
 * The operating company, and the product it operates (PLA-1049).
 *
 * Deliberately fixed constants, not environment or database lookups. These identify the legal
 * entity behind PlayaOS — they are the same on every deployment and for every camp, and a
 * privacy policy that could name a different controller depending on configuration would be
 * worse than useless.
 *
 * This is the counterpart to per-org identity: a camp's name lives in `organizations.name` and
 * is resolved with `getOrgBranding(orgId)` (see `./org-branding`). The distinction matters
 * because the marketing site at the apex `playaos.app` has NO tenant context at all — it is not
 * `{slug}.playaos.app` — so its legal pages describe the company, never a camp.
 *
 * The predecessor to this file read `NEXT_PUBLIC_CAMP_NAME` for the publisher on `/privacy`,
 * which was the wrong source even when set.
 */

/** The legal entity operating the Service. Appears as the data controller in the policies. */
export const COMPANY_LEGAL_NAME = "Feeling Mindful Labs LLC";

/** The product name. What users call the thing; distinct from who operates it. */
export const PRODUCT_NAME = "PlayaOS";
