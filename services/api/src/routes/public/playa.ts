import {
  bmPlayaStats,
  currentBmYear,
  describeAvailability,
  listBmArt,
  listBmCamps,
  listBmEvents,
  listSimilarBmCamps,
  listSimilarBmEvents,
} from "@playa-os/db";
import { Hono } from "hono";

/**
 * Public Burning Man events + art (PLA-846 / PLA-847), served from Postgres
 * since PLA-992. These used to call api.burningman.org on every request behind a
 * 1h in-process cache; they now read the ingested `bm_*` tables, so an upstream
 * outage can no longer stall or empty a response.
 *
 * `note` is non-null only when the list is empty, and says whether the year is
 * simply unpublished or our sync is failing — a bare `[]` cannot distinguish
 * those, and the two call for opposite reactions.
 *
 * No auth; rate-limited via the parent publicRouter.
 */
export const publicPlaya = new Hono();

/** Reject junk before it reaches SQL; an out-of-range year is a client error, not an empty list. */
function parseYear(raw: string | undefined): number | null {
  if (raw === undefined) return currentBmYear();
  const year = Number(raw);
  // 1986 is the first burn; +1 allows querying next year's data the moment it lands.
  if (!Number.isInteger(year) || year < 1986 || year > currentBmYear() + 1) return null;
  return year;
}

publicPlaya.get("/events", async (c) => {
  const year = parseYear(c.req.query("year"));
  if (year === null) return c.json({ error: "Invalid year" }, 400);
  const { items, total, availability } = await listBmEvents({ year, query: c.req.query("query") });
  return c.json({ events: items, total, year, note: describeAvailability(availability, "event", year) });
});

publicPlaya.get("/art", async (c) => {
  const year = parseYear(c.req.query("year"));
  if (year === null) return c.json({ error: "Invalid year" }, 400);
  const { items, total, availability } = await listBmArt({ year, query: c.req.query("query") });
  return c.json({ art: items, total, year, note: describeAvailability(availability, "art", year) });
});

publicPlaya.get("/camps", async (c) => {
  const year = parseYear(c.req.query("year"));
  if (year === null) return c.json({ error: "Invalid year" }, 400);
  const { items, total, availability } = await listBmCamps({ year, query: c.req.query("query") });
  return c.json({ camps: items, total, year, note: describeAvailability(availability, "camp", year) });
});

publicPlaya.get("/stats", async (c) => {
  const year = parseYear(c.req.query("year"));
  if (year === null) return c.json({ error: "Invalid year" }, 400);
  return c.json({ stats: await bmPlayaStats(year), year });
});

function parseLimit(raw: string | undefined): number | null {
  if (raw === undefined) return 10;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 50) return null;
  return n;
}

function similarNote(state: string): string | null {
  if (state === "ok" || state === "no_neighbours") return null;
  if (state === "seed_not_found") return "That uid was not found for the requested year.";
  if (state === "seed_not_embedded") return "That uid has no embedding yet, so similar items cannot be computed.";
  return state;
}

publicPlaya.get("/similar/camps", async (c) => {
  const year = parseYear(c.req.query("year"));
  if (year === null) return c.json({ error: "Invalid year" }, 400);
  const uid = c.req.query("uid")?.trim();
  if (!uid) return c.json({ error: "Missing uid" }, 400);
  const limit = parseLimit(c.req.query("limit"));
  if (limit === null) return c.json({ error: "Invalid limit" }, 400);
  const { items, availability } = await listSimilarBmCamps({ year, seedUid: uid, limit });
  return c.json({ camps: items, year, uid, note: similarNote(availability.state) });
});

publicPlaya.get("/similar/events", async (c) => {
  const year = parseYear(c.req.query("year"));
  if (year === null) return c.json({ error: "Invalid year" }, 400);
  const uid = c.req.query("uid")?.trim();
  if (!uid) return c.json({ error: "Missing uid" }, 400);
  const limit = parseLimit(c.req.query("limit"));
  if (limit === null) return c.json({ error: "Invalid limit" }, 400);
  const { items, availability } = await listSimilarBmEvents({ year, seedUid: uid, limit });
  return c.json({ events: items, year, uid, note: similarNote(availability.state) });
});
