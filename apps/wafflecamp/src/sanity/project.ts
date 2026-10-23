/**
 * Canonical Sanity project id (public; exposed in client bundles and API URLs).
 * Used when NEXT_PUBLIC_SANITY_PROJECT_ID is unset so `sanity deploy` and Next.js builds
 * still embed a valid id — avoids "Configuration must contain projectId" on *.sanity.studio.
 */
export const SANITY_PROJECT_ID_FALLBACK = "191uu26y";

/**
 * Resolved project id used by the app and Studio. Prefer the public env var when present,
 * but fall back to the canonical public id so all callers share the same effective value.
 */
export const SANITY_PROJECT_ID = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID?.trim() || SANITY_PROJECT_ID_FALLBACK;

export const SANITY_DATASET_DEFAULT = "production";
