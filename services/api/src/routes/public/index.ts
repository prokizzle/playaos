import { Hono } from "hono";

import { publicRateLimit } from "../../middleware/public-rate-limit";
import { publicCamps } from "./camps";
import { publicDirectory } from "./directory";
import { publicMarketplace } from "./marketplace";
import { publicPacking } from "./packing";
import { publicPackingList } from "./packing-list";
import { publicPlaya } from "./playa";
import { publicSupportRequests } from "./support-requests";

/**
 * Anonymous public API surface (/api/public/*) for the gift layer (PLA-843).
 *
 * No API key, no camp key — genuinely anonymous reads consumed by the public
 * web app, the public MCP, and AI-platform skills. Mounted outside withApiKey(),
 * so it gets the global middleware (request id, logging, cors, body limit) but
 * no auth. An IP-based rate limit stands in for the api-key limiter, which can't
 * gate anonymous traffic. Only non-sensitive public data belongs here.
 *
 * Gift-layer endpoints (events/art, packing list, camp directory, marketplace
 * search) attach to this router in later slices.
 */
export const publicRouter = new Hono();

publicRouter.use("*", publicRateLimit());

// Liveness probe for the public surface — confirms the anonymous path is wired.
publicRouter.get("/health", (c) => c.json({ ok: true, service: "public" }));

// Canonical Burning Man packing list (PLA-850).
publicRouter.route("/packing-list", publicPackingList);

// Crowdsourced packing catalog + personal items — browse/vote/add (M6.8).
publicRouter.route("/packing", publicPacking);

// Burning Man events + art (PLA-846 / PLA-847).
publicRouter.route("/playa", publicPlaya);

// Public camp directory (PLA-853).
publicRouter.route("/directory", publicDirectory);

// Public marketplace browse + search (M4).
publicRouter.route("/marketplace", publicMarketplace);

// Caller's own camp memberships (PLA-1111).
publicRouter.route("/camps", publicCamps);

// Public support form → platform owner's inbox (PLA-492).
publicRouter.route("/support-requests", publicSupportRequests);
