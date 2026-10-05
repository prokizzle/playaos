import { createOpenAPI } from "fumadocs-openapi/server";

import document from "../../apps/docs/openapi.json";

interface OpenApiDocument extends Record<string, unknown> {
  tags?: Array<{ name: string }>;
  paths: Record<string, Record<string, { tags?: string[] }>>;
}

const spec = structuredClone(document) as OpenApiDocument;
const canonicalTags = new Map<string, string>();

for (const tag of spec.tags ?? []) {
  canonicalTags.set(tag.name.toLowerCase(), canonicalTags.get(tag.name.toLowerCase()) ?? tag.name);
}

for (const path of Object.values(spec.paths)) {
  for (const operation of Object.values(path)) {
    operation.tags = operation.tags?.map((tag) => {
      const canonical = canonicalTags.get(tag.toLowerCase()) ?? tag;
      canonicalTags.set(tag.toLowerCase(), canonical);
      return canonical;
    });
  }
}

spec.tags = [...canonicalTags.values()].map((name) => ({ name }));

export const openapi = createOpenAPI({ input: { playaos: spec } });
