import { swaggerUI } from "@hono/swagger-ui";
import { OpenAPIHono } from "@hono/zod-openapi";

import { accountsRouter } from "./accounts";
import { applicationsRouter } from "./applications";
import { bikesRouter } from "./bikes";
import { bookkeepingRouter } from "./bookkeeping";
import { budgetRouter } from "./budget";
import { contactsRouter } from "./contacts";
import { documentsRouter } from "./documents";
import { duesRouter } from "./dues";
import { inventoryRouter } from "./inventory";
import { kitchenRouter } from "./kitchen";
import { membersRouter } from "./members";
import { notificationsRouter } from "./notifications";
import { orgRouter } from "./org";
import { paymentsRouter } from "./payments";
import { realtimeRouter } from "./realtime";
import { referralsRouter } from "./referrals";
import { sheltersRouter } from "./shelters";
import { shiftsRouter } from "./shifts";
import { tagsRouter } from "./tags";

export const v1Router = new OpenAPIHono();

// Register the Bearer API key security scheme
v1Router.openAPIRegistry.registerComponent("securitySchemes", "apiKey", {
  type: "http",
  scheme: "bearer",
  description: "API key in the format pk_live_*",
});

// Mount domain routers.
// membersRouter is mounted LAST so its `/members/{id}` param route does not
// shadow literal `/members/<resource>` routes (e.g. /members/documents,
// /members/bikes, /members/shelter) registered by other routers — Hono matches
// mounted sub-apps in registration order, so the param route would otherwise
// swallow those paths and fail uuid validation.
v1Router.route("/", accountsRouter);
v1Router.route("/", applicationsRouter);
v1Router.route("/", budgetRouter);
v1Router.route("/", bookkeepingRouter);
v1Router.route("/", contactsRouter);
v1Router.route("/", duesRouter);
v1Router.route("/", shiftsRouter);
v1Router.route("/", tagsRouter);
v1Router.route("/", documentsRouter);
v1Router.route("/", orgRouter);
v1Router.route("/", notificationsRouter);
v1Router.route("/", paymentsRouter);
v1Router.route("/", realtimeRouter);
v1Router.route("/", bikesRouter);
v1Router.route("/", referralsRouter);
v1Router.route("/", sheltersRouter);
v1Router.route("/", kitchenRouter);
v1Router.route("/", inventoryRouter);
// Mounted last — see note above (avoids /members/{id} shadowing literal /members/* routes).
v1Router.route("/", membersRouter);

// OpenAPI document metadata — single source of truth shared by the live
// `/openapi.json` route and scripts/export-openapi.ts so the two never drift.
export const openApiDocConfig = {
  openapi: "3.0.0",
  info: {
    title: "PlayaOS API",
    version: "1.0.0",
    description: "REST API for PlayaOS — authenticate with an API key (pk_live_*) via Bearer token.",
  },
} as const;

// OpenAPI spec + Swagger UI
v1Router.doc("/openapi.json", openApiDocConfig);

v1Router.get("/docs", swaggerUI({ url: "/api/v1/openapi.json" }));
