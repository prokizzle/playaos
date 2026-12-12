/** Where non-staff are pointed to get a camp: orgs are provisioned by PlayaOS staff only (ADR-135). */
export const CAMP_REQUEST_EMAIL = "hello@playaos.app";

export const CAMP_REQUEST_MAILTO = `mailto:${CAMP_REQUEST_EMAIL}?subject=${encodeURIComponent("Request a camp on PlayaOS")}`;
