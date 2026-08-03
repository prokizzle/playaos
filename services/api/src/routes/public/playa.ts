import { currentBmYear, describeAvailability, listBmArt, listBmEvents } from "@playa-os/db";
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
