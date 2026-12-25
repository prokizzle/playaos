import { swaggerUI } from "@hono/swagger-ui";
import { OpenAPIHono } from "@hono/zod-openapi";

import { publicRateLimit } from "../../middleware/public-rate-limit";
import { accountsRouter } from "./accounts";
import { accountsAdminRouter } from "./accounts-admin";
import { adminBikesRouter } from "./admin-bikes";
import { announcementsRouter } from "./announcements";
import { applicationMessagingRouter } from "./application-messaging";
import { applicationsRouter } from "./applications";
import { applicationsAdminRouter } from "./applications-admin";
import { auditRouter } from "./audit";
import { bikeInterestAdminRouter } from "./bike-interest-admin";
import { bikeRentalsRouter } from "./bike-rentals";
import { bikesRouter } from "./bikes";
import { bookkeepingRouter } from "./bookkeeping";
import { bookkeepingAdminRouter } from "./bookkeeping-admin";
import { budgetRouter } from "./budget";
import { campSettingsAdminRouter } from "./camp-settings-admin";
import { checkinsRouter } from "./checkins";
import { contactsRouter } from "./contacts";
import { documentsRouter } from "./documents";
import { duesRouter } from "./dues";
import { emailsRouter } from "./emails";
import { eventsRouter } from "./events";
import { exportRouter } from "./export";
import { givebutterRouter } from "./givebutter";
import { givebutterCatalogAdminRouter } from "./givebutter-catalog-admin";
import { givebutterWidgetsAdminRouter } from "./givebutter-widgets-admin";
import { groupsRouter } from "./groups";
import { importantDatesRouter } from "./important-dates";
import { importantDatesAdminRouter } from "./important-dates-admin";
import { inventoryRouter } from "./inventory";
import { kitchenRouter } from "./kitchen";
import { logisticsRouter } from "./logistics";
import { meetingsRouter } from "./meetings";
import { memberBikesRouter } from "./member-bikes";
import { memberBootstrapRouter } from "./member-bootstrap";
import { memberDirectoryOptionsRouter } from "./member-directory-options";
import { memberOnboardingRouter } from "./member-onboarding";
import { memberPaymentsRouter } from "./member-payments";
import { memberPushPreferencesRouter } from "./member-push-preferences";
import { memberSelfProfileRouter } from "./member-self-profile";
import { membersRouter } from "./members";
import { membersAdminOperationsRouter } from "./members-admin-operations";
import { notificationsRouter } from "./notifications";
import { onboardingRouter } from "./onboarding";
import { orgRouter } from "./org";
import { packingRouter } from "./packing";
import { paymentsRouter } from "./payments";
import { paymentsAdminRouter } from "./payments-admin";
import { photoExportsRouter } from "./photo-exports";
import { publicBookingRouter } from "./public-booking";
import { realtimeRouter } from "./realtime";
import { referralsRouter } from "./referrals";
import { reportsRouter } from "./reports";
import { sapRouter } from "./sap";
import { schedulingRouter } from "./scheduling";
import { schedulingAdminRouter } from "./scheduling-admin";
import { schedulingFeedRouter } from "./scheduling-feed";
import { scholarshipsRouter } from "./scholarships";
import { scholarshipsAdminRouter } from "./scholarships-admin";
import { sheetdbRouter } from "./sheetdb";
import { shelterPayerRequestsRouter } from "./shelter-payer-requests";
import { shelterSelfRouter } from "./shelter-self";
import { shelterSocialRouter } from "./shelter-social";
import { sheltersRouter } from "./shelters";
import { sheltersAdminOperationsRouter } from "./shelters-admin-operations";
import { shiftMemberMobileRouter } from "./shift-member-mobile";
import { shiftMemberViewRouter } from "./shift-member-view";
import { shiftOperationsRouter } from "./shift-operations";
import { shiftPlannerRouter } from "./shift-planner";
import { shiftWorkflowRouter } from "./shift-workflow";
import { shiftsRouter } from "./shifts";
import { summerCampRouter } from "./summer-camp";
import { tagsRouter } from "./tags";
import { tasksRouter } from "./tasks";
import { ticketsRouter } from "./tickets";
import { vehiclePassesRouter } from "./vehicle-passes";
import { vendorsRouter } from "./vendors";
import { webhookAdminRouter } from "./webhook-admin";
import { createHash } from "node:crypto";

export const v1Router = new OpenAPIHono();

// Register the Bearer API key security scheme
v1Router.openAPIRegistry.registerComponent("securitySchemes", "apiKey", {
  type: "http",
  scheme: "bearer",
  description: "API key in the format pk_live_*",
});

// Member token (PLA-1193): a Supabase session JWT identifying the acting
// person, sent alongside the org key. The org key names the org, the token
// names the member, and the API resolves the profile by (orgId, sub) — a
// login-session JWT carries no org claims of its own.
v1Router.openAPIRegistry.registerComponent("securitySchemes", "memberToken", {
  type: "apiKey",
  in: "header",
  name: "X-PlayaOS-Member-Token",
  description:
    "Supabase session JWT of the acting member. Required by member-scoped endpoints; pairs with the org API key.",
});

// OpenAPI document metadata — single source of truth shared by the live
// `/openapi.json` route and scripts/export-openapi.ts so the two never drift.
export const openApiDocConfig = {
  openapi: "3.0.0" as const,
  info: {
    title: "PlayaOS API",
    version: "1.0.0",
    description:
      "REST API for PlayaOS — authenticate with an API key (pk_live_*) via Bearer token. " +
      "Camp documents (the content editor) are under Documents. Google Drive is not available: " +
      "Drive access is bound to a specific admin's personal Google account, and API keys " +
      "identify a camp, not a person. The org-level Google connection is camp-calendar only.",
  },
  // Mutable array: Hono's OpenAPIObjectConfig types `tags` as TagObject[], not readonly.
  tags: [
    {
      name: "Drive",
      description:
        "Not exposed. Google Drive in the portal is a per-admin personal OAuth connection " +
        "(drive.readonly / drive.file on that admin's account). Org API keys resolve " +
        "{orgId, scopes, keyId} with no user identity, so there is no safe token to use. " +
        "The org Google connection requests calendar scopes only (ADR-027). Use Documents " +
        "for camp-owned content. An org-level Drive connection would be a separate product decision.",
    },
  ],
};

// OpenAPI spec + Swagger UI — public, no API key (ADR-136). Registered BEFORE
// the domain routers on purpose: each of them mounts at "/" with
// use("*", ...withApiKey()), and Hono runs handlers in registration order, so
// a route registered after any mount sits behind that mount's key check. These
// two handlers answer without calling next(), so no later key middleware runs
// for them. Do not register anything else here.
//
// Anonymous, so they get the per-IP limit of /api/public/* (one limiter, shared
// by both paths). The spec (~1.7 MB, built from ~70 routers) is built once per
// instance, on the first request, when every router below is already mounted,
// and served with Cache-Control and an ETag.
const SPEC_CACHE_CONTROL = "public, max-age=300";
const publicSpecRateLimit = publicRateLimit();

let cachedSpec: { body: string; etag: string } | undefined;

function publicSpec(): { body: string; etag: string } {
  if (!cachedSpec) {
    const body = JSON.stringify(v1Router.getOpenAPIDocument(openApiDocConfig));
    cachedSpec = { body, etag: `"${createHash("sha256").update(body).digest("base64url")}"` };
  }
  return cachedSpec;
}

v1Router.get("/openapi.json", publicSpecRateLimit, (c) => {
  const { body, etag } = publicSpec();
  c.header("Cache-Control", SPEC_CACHE_CONTROL);
  c.header("ETag", etag);
  if (c.req.header("if-none-match") === etag) return c.body(null, 304);
  c.header("Content-Type", "application/json; charset=UTF-8");
  return c.body(body);
});

v1Router.get("/docs", publicSpecRateLimit, swaggerUI({ url: "/api/v1/openapi.json" }));

// Mount domain routers.
// membersRouter is mounted LAST so its `/members/{id}` param route does not
// shadow literal `/members/<resource>` routes (e.g. /members/documents,
// /members/bikes, /members/shelter) registered by other routers — Hono matches
// mounted sub-apps in registration order, so the param route would otherwise
// swallow those paths and fail uuid validation.
v1Router.route("/", memberDirectoryOptionsRouter);
v1Router.route("/", accountsRouter);
v1Router.route("/", applicationsRouter);
v1Router.route("/", applicationsAdminRouter);
v1Router.route("/", announcementsRouter);
v1Router.route("/", budgetRouter);
v1Router.route("/", bookkeepingRouter);
v1Router.route("/", contactsRouter);
v1Router.route("/", duesRouter);
v1Router.route("/", emailsRouter);
v1Router.route("/", givebutterRouter);
v1Router.route("/", schedulingRouter);
v1Router.route("/", shiftsRouter);
v1Router.route("/", tagsRouter);
v1Router.route("/", groupsRouter);
v1Router.route("/", importantDatesRouter);
v1Router.route("/", documentsRouter);
v1Router.route("/", orgRouter);
v1Router.route("/", eventsRouter);
v1Router.route("/", notificationsRouter);
v1Router.route("/", paymentsRouter);
v1Router.route("/", realtimeRouter);
v1Router.route("/", bikesRouter);
v1Router.route("/", bikeRentalsRouter);
v1Router.route("/", referralsRouter);
v1Router.route("/", shelterPayerRequestsRouter);
v1Router.route("/", shelterSocialRouter);
v1Router.route("/", sheltersRouter);
v1Router.route("/", kitchenRouter);
v1Router.route("/", inventoryRouter);
v1Router.route("/", tasksRouter);
v1Router.route("/", checkinsRouter);
v1Router.route("/", logisticsRouter);
v1Router.route("/", vehiclePassesRouter);
v1Router.route("/", vendorsRouter);
v1Router.route("/", ticketsRouter);
v1Router.route("/", scholarshipsAdminRouter);
v1Router.route("/", scholarshipsRouter);
v1Router.route("/", meetingsRouter);
v1Router.route("/", onboardingRouter);
v1Router.route("/", packingRouter);
v1Router.route("/", sapRouter);
v1Router.route("/", auditRouter);
v1Router.route("/", reportsRouter);
v1Router.route("/", exportRouter);
v1Router.route("/", photoExportsRouter);
v1Router.route("/", summerCampRouter);
v1Router.route("/", sheetdbRouter);
v1Router.route("/", accountsAdminRouter);
v1Router.route("/", bikeInterestAdminRouter);
v1Router.route("/", webhookAdminRouter);
// Mounted last — see note above (avoids /members/{id} shadowing literal /members/* routes).
v1Router.route("/", memberBootstrapRouter);
v1Router.route("/", shelterSelfRouter);
v1Router.route("/", memberBikesRouter);
v1Router.route("/", membersAdminOperationsRouter);
v1Router.route("/", membersRouter);

v1Router.route("/", memberOnboardingRouter);
v1Router.route("/", applicationMessagingRouter);

v1Router.route("/", shiftOperationsRouter);

v1Router.route("/", shiftPlannerRouter);
v1Router.route("/", shiftWorkflowRouter);

v1Router.route("/", memberSelfProfileRouter);

v1Router.route("/", memberPushPreferencesRouter);

v1Router.route("/", shiftMemberViewRouter);

v1Router.route("/", shiftMemberMobileRouter);

v1Router.route("/", sheltersAdminOperationsRouter);

v1Router.route("/", publicBookingRouter);

v1Router.route("/", campSettingsAdminRouter);

v1Router.route("/", adminBikesRouter);

v1Router.route("/", paymentsAdminRouter);

v1Router.route("/", schedulingAdminRouter);

v1Router.route("/", schedulingFeedRouter);

v1Router.route("/", importantDatesAdminRouter);

v1Router.route("/", bookkeepingAdminRouter);

v1Router.route("/", givebutterWidgetsAdminRouter);

v1Router.route("/", givebutterCatalogAdminRouter);

v1Router.route("/", memberPaymentsRouter);
