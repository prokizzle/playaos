/**
 * Share previews (OpenGraph unfurls) for portal pages.
 *
 * Unfurl bots (Slack, iMessage, WhatsApp, Discord…) carry no auth cookies, so the
 * middleware 307s every /admin/* request to /login?redirect=<path>. The login page's
 * generateMetadata() uses this map to serve descriptive OG tags for the page being
 * shared, and /api/og renders a matching preview image.
 *
 * IMPORTANT: everything here is served to logged-out requests. Titles and
 * descriptions must describe what a page is for — never camp data.
 */

export interface PreviewText {
  title: string;
  description: string;
}

export interface SharePreview extends PreviewText {
  /** Normalized internal path being shared (query/hash stripped). */
  path: string;
  /**
   * The map entry that matched: the exact route, or the base route of a prefix match
   * (e.g. "/admin/members" for "/admin/members/abc"). Static map text — safe to render
   * into the OG image; `path` carries a caller-supplied tail and is not.
   */
  route: string;
  /** True when only the generic /admin fallback matched (no specific map entry). */
  generic: boolean;
}

/** Path of the OG image route (must stay in the middleware public-route allowlist). */
export const OG_IMAGE_PATH = "/api/og";

/** Query param naming the shared page on the OG image route. */
export const OG_IMAGE_PATH_PARAM = "path";

/** Fallback preview for admin paths without a specific entry. */
export const GENERIC_ADMIN_PREVIEW: PreviewText = {
  title: "Admin Portal",
  description: "Waffles & House camp management portal.",
};

const EXACT_PREVIEWS: Record<string, PreviewText> = {
  "/admin/dashboard": {
    title: "Admin Dashboard",
    description: "Camp operations at a glance — applications, members, payments, and logistics.",
  },
  "/admin/applications": {
    title: "Applications",
    description: "Review and manage camp membership applications.",
  },
  "/admin/members": {
    title: "Members",
    description: "Camp roster — manage members, roles, and contact details.",
  },
  "/admin/members/photos": {
    title: "Member Photos",
    description: "Download member profile photos or queue a ZIP export.",
  },
  "/admin/accounts": {
    title: "Account Management",
    description: "Resolve duplicates, link accounts, and manage profile status.",
  },
  "/admin/member-tags": {
    title: "Member Tags",
    description: "Create and assign labels to members.",
  },
  "/admin/payments": {
    title: "Transactions",
    description: "Payment records from Givebutter and manual entries.",
  },
  "/admin/dues": {
    title: "Camp Dues",
    description: "Track member dues payments from Givebutter ticket purchases.",
  },
  "/admin/scholarships": {
    title: "Scholarships",
    description: "Manage Givebutter promo code discounts for members.",
  },
  "/admin/shelters": {
    title: "Shelters",
    description: "Shelter inventory and member placement.",
  },
  "/admin/shelters/map": {
    title: "Shelter Placement Map",
    description: "Visual map of shelter placement across camp.",
  },
  "/admin/shifts": {
    title: "Shift Calendar",
    description: "Build the shift schedule and track sign-ups.",
  },
  "/admin/packing-list": {
    title: "Packing List",
    description: "Manage default packing list items for all members.",
  },
  "/admin/tickets": {
    title: "Ticket & Vehicle Pass Tracking",
    description: "Track member ticket and vehicle pass status.",
  },
  "/admin/sap": {
    title: "Early Arrival Passes",
    description: "Manage Staff Access Passes (SAPs) for build week.",
  },
  "/admin/bikes": {
    title: "Bike Fleet Management",
    description: "Manage bike inventory, check-outs, and returns.",
  },
  "/admin/bikes/all-responses": {
    title: "Bike Interest Responses",
    description: "All bike interest survey responses.",
  },
  "/admin/documents": {
    title: "Documents",
    description: "Camp documents, waivers, and signature tracking.",
  },
  "/admin/documents/signatures": {
    title: "Signed Documents",
    description: "All member signatures across documents.",
  },
  "/admin/email": {
    title: "Email Broadcasts",
    description: "Compose and send email broadcasts to members.",
  },
  "/admin/email/templates": {
    title: "Email Templates",
    description: "Preview rendered email templates as they would appear when sent.",
  },
  // Base route for /admin/email/preview/[templateId] — needed so og:image keyed by the
  // matched route resolves to a non-generic preview (generic paths 404 on /api/og).
  "/admin/email/preview": {
    title: "Email Template Preview",
    description: "Rendered preview of an email template.",
  },
  "/admin/email/history": {
    title: "Email Broadcast History",
    description: "Past email broadcasts and their recipients.",
  },
  "/admin/email/delivery": {
    title: "Email Delivery",
    description: "Email delivery status and diagnostics.",
  },
  "/admin/notifications": {
    title: "Push Notifications",
    description: "Send and review push notifications.",
  },
  "/admin/contacts": {
    title: "Google Contacts",
    description: "Sync member profiles to Google Contacts.",
  },
  "/admin/contacts-sync": {
    title: "Contacts Sync",
    description: "Export camp members to Google Contacts.",
  },
  "/admin/meetings": {
    title: "Meetings",
    description: "Schedule camp meetings and track RSVPs.",
  },
  "/admin/calendar": {
    title: "Calendar",
    description: "Manage camp events on Google Calendar.",
  },
  "/admin/reports": {
    title: "Reports",
    description: "Camp reports and analytics.",
  },
  "/admin/reports/engagement": {
    title: "Member Engagement",
    description: "Login, RSVP, and payment progression.",
  },
  "/admin/reports/readiness": {
    title: "Member Readiness",
    description: "Outstanding tasks and readiness status for all camp members.",
  },
  "/admin/reports/meals": {
    title: "Daily Meals Headcount",
    description: "Breakfast, lunch, and dinner attendance by event phase.",
  },
  "/admin/reports/build-strike": {
    title: "Build & Strike Availability",
    description: "Members available to help with build week or strike.",
  },
  "/admin/headcounts": {
    title: "Headcounts",
    description: "Meals, build week, event week, and strike headcounts.",
  },
  "/admin/headcounts/tshirts": {
    title: "T-Shirt Sizes",
    description: "T-shirt size breakdown for swag ordering.",
  },
  "/admin/headcounts/arrivals": {
    title: "Arrivals & Departures",
    description: "Member arrival and departure date distribution.",
  },
  "/admin/headcounts/dietary": {
    title: "Dietary Restrictions",
    description: "Dietary restriction breakdown for meal planning.",
  },
  "/admin/headcounts/strike": {
    title: "Strike Crew",
    description: "Members staying for strike (post-event teardown).",
  },
  "/admin/headcounts/build-week": {
    title: "Build Week",
    description: "Members arriving during build week (early arrival).",
  },
  "/admin/bookkeeping/active-year": {
    title: "Active Year Bookkeeping",
    description: "Open, close, and roll over the current camp year.",
  },
  "/admin/bookkeeping/archive": {
    title: "Bookkeeping Archive",
    description: "Browse bookkeeping records for any camp year.",
  },
  "/admin/bookkeeping/exports": {
    title: "Ops Binder Export",
    description: "Export camp data and generate ops binder hard copies.",
  },
  "/admin/audit": {
    title: "Audit Log",
    description: "System events, webhooks, and email activity.",
  },
  "/admin/webhooks": {
    title: "Webhook Logs",
    description: "Incoming webhook events and retries.",
  },
  "/admin/export": {
    title: "Data Export",
    description: "Export camp data.",
  },
  "/admin/logistics": {
    title: "Logistics Dashboard",
    description: "Headcounts and logistics queries for planning.",
  },
  "/admin/logistics/unsure-dates": {
    title: "Unsure Travel Dates",
    description: "Members without an arrival or departure date.",
  },
  "/admin/studio": {
    title: "Sanity Studio",
    description: "Edit marketing site content.",
  },
  "/admin/settings": {
    title: "Advanced Settings",
    description: "System configuration and administrative tools.",
  },
  "/admin/settings/contracts": {
    title: "Contract Letterhead",
    description: "Branding shown on contracts and waivers.",
  },
  "/admin/settings/cron": {
    title: "Scheduled Jobs",
    description: "Automated reminder emails and cron job settings.",
  },
  "/admin/settings/dates": {
    title: "Important Dates",
    description: "Key camp dates and deadlines.",
  },
  "/admin/settings/fees": {
    title: "RV Fees",
    description: "RV and vehicle fee settings.",
  },
  "/admin/settings/givebutter": {
    title: "Givebutter Settings",
    description: "Catalog cache and active-tier configuration.",
  },
  "/admin/settings/givebutter-widgets": {
    title: "Givebutter Widgets",
    description: "Dues, RV add-on, and donation widget configuration.",
  },
  "/admin/settings/integrations": {
    title: "Integrations",
    description: "Google services and Resend contact sync.",
  },
  "/admin/settings/notifications": {
    title: "Notification Preferences",
    description: "Choose which admin emails and alerts you receive.",
  },
  "/admin/settings/scheduling": {
    title: "Interview Scheduling",
    description: "Availability for applicant interviews.",
  },
  "/admin/settings/theme": {
    title: "Theme Settings",
    description: "Customize the appearance of the admin dashboard.",
  },
  "/admin/settings/years": {
    title: "Camp Years",
    description: "Camp year configuration.",
  },
};

/**
 * Previews for dynamic routes, keyed by path prefix (trailing slash included).
 * Matched longest-first after exact lookup fails.
 */
const PREFIX_PREVIEWS: [prefix: string, text: PreviewText][] = [
  [
    "/admin/applications/",
    { title: "Application Review", description: "Applicant responses, vetting notes, and decisions." },
  ],
  ["/admin/members/", { title: "Member Profile", description: "Member details, dues, and readiness." }],
  ["/admin/documents/", { title: "Document Detail", description: "Document content and signature status." }],
  ["/admin/email/preview/", { title: "Email Template Preview", description: "Rendered preview of an email template." }],
  ["/admin/headcounts/", { title: "Daily Headcount", description: "Headcount for a specific day." }],
  [
    "/admin/bookkeeping/archive/",
    { title: "Bookkeeping Year", description: "Bookkeeping records for a past camp year." },
  ],
  ["/admin/studio/", { title: "Sanity Studio", description: "Edit marketing site content." }],
].sort((a, b) => (b[0] as string).length - (a[0] as string).length) as [string, PreviewText][];

/**
 * Resolve the share preview for an internal path (e.g. the login page's ?redirect= value).
 * Returns null for anything that isn't a plain internal admin path — callers then fall
 * back to the site-wide default metadata.
 */
export function getSharePreviewForPath(rawPath: string | null | undefined): SharePreview | null {
  if (!rawPath || typeof rawPath !== "string") return null;
  const trimmed = rawPath.trim();
  // Internal absolute paths only — no external URLs, protocol-relative URLs, or traversal.
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return null;
  if (trimmed.includes("..") || trimmed.includes("\\")) return null;

  const withoutQuery = trimmed.split(/[?#]/)[0] ?? trimmed;
  const path = withoutQuery.length > 1 ? withoutQuery.replace(/\/+$/, "") : withoutQuery;

  const exact = EXACT_PREVIEWS[path];
  if (exact) return { path, route: path, generic: false, ...exact };

  for (const [prefix, text] of PREFIX_PREVIEWS) {
    if (path.startsWith(prefix) && path.length > prefix.length) {
      return { path, route: prefix.replace(/\/$/, ""), generic: false, ...text };
    }
  }

  if (path === "/admin" || path.startsWith("/admin/")) {
    return { path, route: "/admin", generic: true, ...GENERIC_ADMIN_PREVIEW };
  }

  return null;
}

/** Relative URL of the OG preview image for a shared path (resolves via metadataBase). */
export function getOgImageUrl(path: string): string {
  return `${OG_IMAGE_PATH}?${OG_IMAGE_PATH_PARAM}=${encodeURIComponent(path)}`;
}
