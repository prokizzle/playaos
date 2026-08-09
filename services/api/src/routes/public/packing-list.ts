import { getPackingTemplate, SHELTER_TYPES } from "@playa-os/db";
import { Hono } from "hono";

/**
 * Public canonical Burning Man packing list (PLA-850) — now reads the curated
 * packing_template_items table instead of a compiled-in constant, so an edit to
 * the base list reaches this endpoint without a deploy. No DB write, no auth.
 * Consumed by the public web app, the public MCP, and AI-platform skills.
 */
export const publicPackingList = new Hono();

function parseShelter(value: string | undefined): string | null {
  // A public, unauthenticated endpoint: an invalid value is coerced to "unfiltered"
  // rather than erroring, so a malformed query string never breaks the page.
  return value && (SHELTER_TYPES as readonly string[]).includes(value) ? value : null;
}

publicPackingList.get("/", async (c) => {
  const items = await getPackingTemplate(parseShelter(c.req.query("shelter")));
  const byCategory = new Map<string, Array<{ name: string; notes: string | null }>>();
  for (const item of items) {
    const bucket = byCategory.get(item.category) ?? [];
    bucket.push({ name: item.name, notes: item.notes });
    byCategory.set(item.category, bucket);
  }
  const categories = [...byCategory].map(([name, catItems]) => ({ name, items: catItems }));
  return c.json({ categories });
});
