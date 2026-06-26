import { DEFAULT_PACKING_LIST } from "@playa-os/db";
import { Hono } from "hono";

/**
 * Public canonical Burning Man packing list (PLA-850) — the static, shared
 * DEFAULT_PACKING_LIST seed served anonymously. No DB, no auth. Consumed by the
 * public web app, the public MCP, and AI-platform skills.
 */
export const publicPackingList = new Hono();

publicPackingList.get("/", (c) => c.json({ categories: DEFAULT_PACKING_LIST }));
