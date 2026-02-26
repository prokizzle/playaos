/**
 * Sanity client for CMS content (replaces Storyblok).
 * Uses next-sanity createClient; draft content when perspective is preview + token.
 */

import { createClient } from "next-sanity";

const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID;
const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET ?? "production";
const apiVersion = process.env.NEXT_PUBLIC_SANITY_API_VERSION ?? "2024-01-01";
const token = process.env.SANITY_API_READ_TOKEN;

export const sanityClient = createClient({
  projectId: projectId ?? "",
  dataset,
  apiVersion,
  useCdn: true,
  perspective: "published",
});

/** Client with draft/preview content (use when draft mode or preview param). */
export const sanityPreviewClient = createClient({
  projectId: projectId ?? "",
  dataset,
  apiVersion,
  useCdn: false,
  perspective: "previewDrafts",
  token: token ?? undefined,
});

export function getClient(useDraft: boolean) {
  return useDraft ? sanityPreviewClient : sanityClient;
}

export function isSanityConfigured(): boolean {
  return Boolean(projectId && dataset);
}
