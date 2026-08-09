import type { ShelterType } from "../../schema/packing-template";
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
      });
    }
  }
  return rows;
}
