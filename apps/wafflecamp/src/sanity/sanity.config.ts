import { visionTool } from "@sanity/vision";
import { defineConfig } from "sanity";
import { presentationTool } from "sanity/presentation";
import { structureTool } from "sanity/structure";

import { deskStructure } from "./deskStructure";
import { presentationLocations, presentationMainDocuments } from "./presentation/resolve";
import { SANITY_DATASET_DEFAULT, SANITY_PROJECT_ID } from "./project";
import { schemaTypes } from "./schemas";

/** GROQ query tool — helpful for developers; hidden in production unless explicitly enabled. */
const showVisionTool = process.env.NEXT_PUBLIC_SANITY_SHOW_VISION === "true" || process.env.NODE_ENV === "development";

/**
 * Embedded Next.js Studio uses `/admin/studio`. Hosted `sanity deploy` must use `SANITY_STUDIO_BASE_PATH=/`
 * so the bundle matches `*.sanity.studio` (root path).
 */
const studioBasePath = process.env.SANITY_STUDIO_BASE_PATH ?? "/admin/studio";
const isHostedSanityStudio = studioBasePath === "/";

const appOrigin = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");

/** Presentation: relative URLs for same-origin embedded Studio; absolute when Studio is on *.sanity.studio. */
const PREVIEW_URL =
  isHostedSanityStudio && appOrigin
    ? {
        initial: `${appOrigin}/`,
        previewMode: {
          enable: `${appOrigin}/api/sanity/preview`,
          disable: `${appOrigin}/api/sanity/disable-draft`,
        },
      }
    : {
        initial: "/",
        previewMode: {
          enable: "/api/sanity/preview",
          disable: "/api/sanity/disable-draft",
        },
      };

export default defineConfig({
  name: "wafflecamp",
  title: "Website editor",
  subtitle: "WaffleCamp marketing site",
  projectId: SANITY_PROJECT_ID,
  dataset: process.env.NEXT_PUBLIC_SANITY_DATASET?.trim() || SANITY_DATASET_DEFAULT,
  basePath: studioBasePath,
  plugins: [
    structureTool({
      structure: deskStructure,
    }),
    presentationTool({
      title: "Live preview",
      previewUrl: PREVIEW_URL,
      resolve: {
        locations: presentationLocations,
        mainDocuments: presentationMainDocuments,
      },
    }),
    ...(showVisionTool ? [visionTool({ title: "Query (advanced)" })] : []),
  ],
  schema: {
    types: schemaTypes,
  },
});
