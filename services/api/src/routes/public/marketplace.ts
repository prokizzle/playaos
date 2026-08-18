import {
  addListingImage,
  createListing,
  createListingReply,
  flagListing,
  getFirstImagesForListings,
  getListingImages,
  getListingOwnerId,
  getListingReplyTarget,
  getPublicListingById,
  LISTING_FLAG_REASONS,
  type ListingReplyTarget,
  listListingsByOwner,
  listPublicListings,
} from "@playa-os/db";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { type EmailQueuePayload, enqueue, isQueueEnabled } from "@playa-os/queue";
import { getPresignedDownloadUrl, getPresignedDownloadUrls, getPresignedUploadUrl } from "@playa-os/shared/storage";
import { Hono } from "hono";
import { z } from "zod";

import { getPublicAccount } from "../../lib/public-account-auth";
import { randomUUID } from "node:crypto";

/**
 * Public marketplace (M4), served at /api/public/marketplace.
 *   GET  /listings                    — anonymous browse + FTS search (active, public-safe fields)
 *   GET  /listings/:id/images         — anonymous: active listing's images as short-lived signed URLs
 *   POST /listings                    — create a listing (signed-in public account)
 *   POST /listings/:id/flag           — flag a listing for moderation (signed-in)
 *   POST /listings/:id/image-upload-url — presigned upload URL for an owner's image (signed-in)
 *   POST /listings/:id/images         — attach an uploaded image to a listing (signed-in owner)
 *   POST /listings/:id/reply          — contact the owner; records the reply + queues an email (signed-in)
 * Writes are RLS-enforced (owner = the JWT's sub); the IP rate limit on the
 * parent public router also applies.
 */
export const publicMarketplace = new Hono();

const createListingSchema = z.object({
  category: z.enum([
    "for_sale",
    "free",
    "wanted",
    "services",
    "gigs",
    "housing",
    "lost_found",
    "rides",
    "community",
    "missed_connections",
  ]),
  subcategory: z.string().max(100).optional(),
  title: z.string().min(1).max(100),
  body: z.string().min(1).max(5000),
  price: z.number().int().nonnegative().optional(),
  location: z.string().max(200).optional(),
  replyEmail: z.string().email(),
});

const flagSchema = z.object({ reason: z.enum(LISTING_FLAG_REASONS) });

// `listings.id` is a UUID column — reject non-UUID path params with a clean 400
// rather than letting a Postgres cast error surface as a 500.
const uuidParam = z.string().uuid();

// Cap the thumbnails batch so a crafted ?ids= can't request an unbounded sign set.
const THUMBNAIL_LIMIT = 100;

const attachImageSchema = z.object({
  storagePath: z.string().min(1),
  position: z.number().int().min(1).max(6),
});

const replySchema = z.object({ message: z.string().max(2000).optional() });

function emailsMatch(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function escapeHtml(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch,
  );
}

/**
 * Build the owner-notification email for a marketplace reply. The reply message
 * (untrusted) and title are HTML-escaped. `orgId` is empty — this is an org-less
 * gift-layer email; the SES worker falls back to the platform default sender.
 */
function buildReplyEmail(target: ListingReplyTarget, replierEmail: string | null, message?: string): EmailQueuePayload {
  const fromName = process.env.SES_FROM_NAME ?? "PlayaOS";
  // `SES_FROM_EMAIL` is the documented/deployed var (.env.example, compose);
  // `SES_FROM_ADDRESS` is what the worker's SES adapter reads. Accept either.
  const fromAddress = process.env.SES_FROM_EMAIL ?? process.env.SES_FROM_ADDRESS ?? "noreply@playaos.app";
  const contact = replierEmail
    ? `<p>Reply to them at <a href="mailto:${escapeHtml(replierEmail)}">${escapeHtml(replierEmail)}</a>.</p>`
    : "";
  const body = message ? `<blockquote>${escapeHtml(message)}</blockquote>` : "";
  // Strip CR/LF from every value that lands in an email header (subject, To,
  // Reply-To) — a newline there is an email-header-injection vector. The
  // addresses are already format-validated, but defense-in-depth is cheap.
  const headerSafe = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
  return {
    type: "email",
    to: headerSafe(target.replyEmail),
    subject: `New reply to your listing "${headerSafe(target.title)}"`,
    emailType: "marketplace_reply",
    html: `<p>Someone replied to your PlayaOS listing <strong>${escapeHtml(target.title)}</strong>.</p>${body}${contact}`,
    from: `${fromName} <${fromAddress}>`,
    orgId: "",
    replyTo: replierEmail ? headerSafe(replierEmail) : undefined,
    retryCount: 0,
  };
}

publicMarketplace.get("/listings", async (c) => {
  const category = c.req.query("category") || undefined;
  const query = c.req.query("q") || undefined;
  const limitParam = c.req.query("limit");
  const offsetParam = c.req.query("offset");
  const limit = limitParam ? Number.parseInt(limitParam, 10) : undefined;
  const offset = offsetParam ? Number.parseInt(offsetParam, 10) : undefined;

  const listings = await listPublicListings({
    category,
    query,
    limit: Number.isFinite(limit) ? limit : undefined,
    offset: Number.isFinite(offset) ? offset : undefined,
  });
  return c.json({ listings });
});

publicMarketplace.get("/mine", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);
  return c.json({ listings: await listListingsByOwner(auth.account.supabaseUserId) });
});

publicMarketplace.get("/listings/:id/images", async (c) => {
  const listingId = c.req.param("id");
  if (!uuidParam.safeParse(listingId).success) {
    return c.json({ error: "Invalid listing id" }, 400);
  }

  // Only expose images for an ACTIVE listing (404 otherwise — don't leak a
  // removed listing's photos).
  const listing = await getPublicListingById(listingId);
  if (!listing) return c.json({ error: "Listing not found" }, 404);

  // Resolve each stored path to a short-lived signed URL (the service role lives
  // here, not on the marketing site). Signed + expiring → no durable hotlink /
  // crawler-indexed asset → bounded Storage egress.
  const rows = await getListingImages(listingId);
  // allSettled, not all: one image's signing failure shouldn't 500 the whole
  // gallery — return the ones that signed.
  const settled = await Promise.allSettled(
    rows.map(async (r) => ({ url: await getPresignedDownloadUrl(r.storagePath), position: r.position })),
  );
  const images = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  // Surface signing failures (e.g. misconfigured bucket/credentials) instead of
  // silently looking like a listing with no images.
  const signFailures = rows.length - images.length;
  if (signFailures > 0) {
    logError(new Error(`marketplace: ${signFailures}/${rows.length} image signings failed`), {
      action: "marketplace.images.sign",
      extra: { listingId },
    });
  }
  // The URLs are short-lived + signed — never let an intermediary cache the JSON
  // (would serve expired URLs and extend the replay window).
  c.header("Cache-Control", "private, no-store");
  return c.json({ images });
});

publicMarketplace.get("/thumbnails", async (c) => {
  // Anonymous batch: first signed image per active listing, for browse cards.
  // Dedupe before the cap so repeated UUIDs can't waste DB/signing work or
  // crowd out distinct listings from the capped batch.
  const ids = [
    ...new Set(
      (c.req.query("ids") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter((id) => uuidParam.safeParse(id).success),
    ),
  ].slice(0, THUMBNAIL_LIMIT);

  c.header("Cache-Control", "private, no-store");
  if (ids.length === 0) return c.json({ thumbnails: {} });

  const firstByListing = await getFirstImagesForListings(ids);
  const signed = await getPresignedDownloadUrls([...firstByListing.values()]);
  const thumbnails: Record<string, string> = {};
  for (const [listingId, path] of firstByListing) {
    const url = signed.get(path);
    if (url) thumbnails[listingId] = url;
  }
  return c.json({ thumbnails });
});

publicMarketplace.post("/listings", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const parsed = createListingSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid listing", issues: parsed.error.issues }, 400);
  }

  if (!auth.account.email) {
    return c.json({ error: "Account email required to create a listing" }, 400);
  }
  if (!emailsMatch(parsed.data.replyEmail, auth.account.email)) {
    return c.json({ error: "Reply email must match the signed-in account email" }, 400);
  }

  const { id } = await createListing(
    { supabaseUserId: auth.account.supabaseUserId },
    { ...parsed.data, replyEmail: auth.account.email },
  );
  return c.json({ id }, 201);
});

publicMarketplace.post("/listings/:id/flag", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const listingId = c.req.param("id");
  if (!uuidParam.safeParse(listingId).success) {
    return c.json({ error: "Invalid listing id" }, 400);
  }

  const parsed = flagSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid flag reason" }, 400);
  }

  const listing = await getPublicListingById(listingId);
  if (!listing) return c.json({ error: "Listing not found" }, 404);

  await flagListing({ supabaseUserId: auth.account.supabaseUserId }, listingId, parsed.data.reason);
  return c.json({ ok: true }, 201);
});

publicMarketplace.post("/listings/:id/image-upload-url", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const listingId = c.req.param("id");
  if (!uuidParam.safeParse(listingId).success) {
    return c.json({ error: "Invalid listing id" }, 400);
  }

  const listing = await getPublicListingById(listingId);
  if (!listing) return c.json({ error: "Listing not found" }, 404);

  const ownerId = await getListingOwnerId(listingId);
  if (!ownerId) return c.json({ error: "Listing not found" }, 404);
  if (ownerId !== auth.account.supabaseUserId) return c.json({ error: "Not your listing" }, 403);

  // Key is namespaced under the owner so the attach step can verify ownership of
  // the path too (defense-in-depth alongside the RLS write policy).
  const storagePath = `marketplace/${auth.account.supabaseUserId}/${listingId}/${randomUUID()}`;
  const uploadUrl = await getPresignedUploadUrl(storagePath, "image/*");
  return c.json({ uploadUrl, storagePath }, 201);
});

publicMarketplace.post("/listings/:id/images", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const listingId = c.req.param("id");
  if (!uuidParam.safeParse(listingId).success) {
    return c.json({ error: "Invalid listing id" }, 400);
  }

  const parsed = attachImageSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "Invalid image", issues: parsed.error.issues }, 400);
  }

  const listing = await getPublicListingById(listingId);
  if (!listing) return c.json({ error: "Listing not found" }, 404);

  // Verify ownership up front so a non-owner gets a clean 403 rather than an RLS
  // insert failure surfacing as a 500.
  const ownerId = await getListingOwnerId(listingId);
  if (!ownerId) return c.json({ error: "Listing not found" }, 404);
  if (ownerId !== auth.account.supabaseUserId) return c.json({ error: "Not your listing" }, 403);

  // The path must live under the caller's own prefix — a client can't attach an
  // arbitrary storage object (RLS still enforces listing ownership on insert).
  if (!parsed.data.storagePath.startsWith(`marketplace/${auth.account.supabaseUserId}/`)) {
    return c.json({ error: "Invalid storage path" }, 400);
  }

  const { id } = await addListingImage(
    { supabaseUserId: auth.account.supabaseUserId },
    { listingId, storagePath: parsed.data.storagePath, position: parsed.data.position },
  );
  return c.json({ id }, 201);
});

publicMarketplace.post("/listings/:id/reply", async (c) => {
  const auth = await getPublicAccount(c.req.header("Authorization"));
  if (auth.account === null) return c.json({ error: auth.error }, auth.status);

  const listingId = c.req.param("id");
  if (!uuidParam.safeParse(listingId).success) {
    return c.json({ error: "Invalid listing id" }, 400);
  }

  const parsed = replySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) {
    return c.json({ error: "Invalid reply" }, 400);
  }

  const listing = await getPublicListingById(listingId);
  if (!listing) return c.json({ error: "Listing not found" }, 404);

  const target = await getListingReplyTarget(listingId);
  if (!target) return c.json({ error: "Listing not found" }, 404);
  if (target.status !== "active") return c.json({ error: "Listing is not active" }, 409);

  await createListingReply({ supabaseUserId: auth.account.supabaseUserId }, listingId);

  // Notify the owner via the email queue → SES worker (org-less gift-layer email).
  // Best-effort: the reply is the source of truth and is already recorded, so a
  // queue hiccup is logged rather than failing the caller's request.
  if (isQueueEnabled("email")) {
    try {
      await enqueue("email", buildReplyEmail(target, auth.account.email, parsed.data.message));
    } catch (err) {
      logError(err, { action: "marketplace.reply.enqueue", extra: { listingId } });
    }
  }

  return c.json({ ok: true }, 201);
});
