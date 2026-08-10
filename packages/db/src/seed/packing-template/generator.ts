import type { PackingTemplateSource, ShelterType } from "../../schema/packing-template";
import { COMMUNITY_PACKING_LIST } from "./community-source";
import { PACKING_TEMPLATE_SOURCE } from "./source";

export interface TemplateRow {
  slug: string;
  category: string;
  name: string;
  notes: string | null;
  shelters: ShelterType[];
  qty: number | null;
  unit: string | null;
  source: string | null;
  contested: string | null;
  sortOrder: number;
  sourceList: PackingTemplateSource;
}

/**
 * Stable natural key from category + name.
 *
 * Deliberately lossy and deterministic: punctuation collapses to hyphens so that
 * "1.5 gal/person/day" and "1-5 gal person day" cannot produce two different slugs
 * for the same item after an editorial tweak.
 */
export function slugify(category: string, name: string): string {
  const seg = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  return `${seg(category)}/${seg(name)}`;
}

export function generateTemplateRows(): TemplateRow[] {
  const rows: TemplateRow[] = [];
  let order = 0;
  for (const category of PACKING_TEMPLATE_SOURCE) {
    for (const item of category.items) {
      rows.push({
        slug: slugify(category.name, item.name),
        category: category.name,
        name: item.name,
        notes: item.notes ?? null,
        shelters: item.shelters ?? [],
        qty: item.qty ?? null,
        unit: item.unit ?? null,
        source: item.source ?? null,
        contested: item.contested ?? null,
        sortOrder: order++,
        sourceList: "curated",
      });
    }
  }
  return rows;
}

/**
 * Sort order offset for community rows so they follow all curated items when both appear in a
 * resolved list, rather than interleaving unpredictably (both counters would otherwise start
 * at 0, and merge order for tied sortOrder values depends on array-push order, not intent).
 */
const COMMUNITY_SORT_OFFSET = 1000;

/** Community-source rows: same slug/shape as generateTemplateRows(), no shelter/qty/source/contested data. */
export function generateCommunityTemplateRows(): TemplateRow[] {
  const rows: TemplateRow[] = [];
  let order = COMMUNITY_SORT_OFFSET;
  for (const category of COMMUNITY_PACKING_LIST) {
    for (const item of category.items) {
      rows.push({
        slug: slugify(category.name, item.name),
        category: category.name,
        name: item.name,
        notes: item.notes ?? null,
        shelters: [],
        qty: null,
        unit: null,
        source: null,
        contested: null,
        sortOrder: order++,
        sourceList: "community",
      });
    }
  }
  return rows;
}
