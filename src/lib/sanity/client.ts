/**
 * Sanity client for CMS content (replaces Storyblok).
 * Uses next-sanity createClient; draft content when perspective is preview + token.
 * Stega (Content Source Maps) is enabled on preview so Vercel Visual Editing can link
 * front-end elements to Sanity Studio. See: https://www.sanity.io/docs/visual-editing/vercel-visual-editing
 */

import { createClient } from "next-sanity";

const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET ?? "production";
const apiVersion = process.env.NEXT_PUBLIC_SANITY_API_VERSION ?? "2024-01-01";
const token = process.env.SANITY_API_READ_TOKEN;

/** Studio URL for Visual Editing "Edit in Sanity Studio" links. Relative path if Studio is embedded, or full URL if hosted. */
const studioUrl = process.env.NEXT_PUBLIC_SANITY_STUDIO_URL ?? "/studio";

/** Enable Content Source Maps for Vercel Visual Editing: preview deployments and local dev (toolbar + Edit Mode). */
const stegaEnabled = process.env.VERCEL_ENV === "preview" || process.env.NODE_ENV === "development";

const stega = {
  studioUrl,
  enabled: stegaEnabled,
};

export const sanityClient = createClient({
  projectId: projectId ?? "",
  dataset,
  apiVersion,
  useCdn: true,
  perspective: "published",
  stega,
});

/** Client with draft/preview content (use when draft mode or preview param). */
export const sanityPreviewClient = createClient({
  projectId: projectId ?? "",
  dataset,
  apiVersion,
  useCdn: false,
  perspective: "previewDrafts",
  token: token ?? undefined,
  stega,
});

export function getClient(useDraft: boolean) {
  return useDraft ? sanityPreviewClient : sanityClient;
}

export function isSanityConfigured(): boolean {
  return Boolean(projectId && dataset);
}
