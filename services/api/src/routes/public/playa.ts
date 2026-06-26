import { fetchPlayaArt, fetchPlayaEvents } from "@playa-os/shared/playa";
import { Hono } from "hono";

/**
 * Public Burning Man events + art (PLA-846 / PLA-847) — anonymous reads from the
 * shared BM data module (one platform key, 1h cache). No auth; rate-limited via
 * the parent publicRouter.
 */
export const publicPlaya = new Hono();

publicPlaya.get("/events", async (c) => c.json({ events: await fetchPlayaEvents() }));

publicPlaya.get("/art", async (c) => c.json({ art: await fetchPlayaArt() }));
