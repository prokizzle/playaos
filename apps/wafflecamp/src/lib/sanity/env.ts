import { SANITY_DATASET_DEFAULT, SANITY_PROJECT_ID } from "@/sanity/project";

export const sanityConfig = {
  projectId: SANITY_PROJECT_ID,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET?.trim() || SANITY_DATASET_DEFAULT,
  apiVersion: "2024-01-01",
  token: process.env.SANITY_API_READ_TOKEN?.trim() || undefined,
  studioUrl: "/admin/studio",
} as const;
