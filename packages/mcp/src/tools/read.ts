/**
 * Read-only MCP tools for PlayaOS.
 *
 * Each tool:
 *   1. Validates the API key + scope via `withScope`
 *   2. Calls a query helper from @playa-os/db with the resolved orgId
 *   3. Returns the result as JSON-serialized MCP content
 *
 * Tools over event-scoped data take `eventId` and the legacy `year` (ADR-132, see
 * `event-scope.ts`). With neither they keep their organization-wide read.
 */

import type { McpServer } from "@modelcontextprotocol/server";
import {
  getBikeById,
  getDocumentById,
  getOrgConfig,
  getProfileById,
  getShelterById,
  listApplications,
  listBikes,
  listDocuments,
  listDuesPayments,
  listEventDuesPayments,
  listEventShelters,
  listEvents,
  listMemberTags,
  listProfiles,
  listShelters,
  listShifts,
} from "@playa-os/db";
import { z } from "zod";

import { withScope } from "../auth.js";
import { safeHandler } from "../tool-helpers.js";
import { READS } from "./annotations.js";
import { readActiveDuesStatus, readAnnualDuesStatus, resolveActiveDuesScope } from "./annual-dues-status.js";
import {
  describeScope,
  eventScopeInput,
  resolveOptionalToolEventScope,
  scopeQueryFilter,
  shelterToolScope,
  tryResolveToolEventScope,
} from "./event-scope.js";

export function registerReadTools(server: McpServer): void {
  // ─── playaos_list_members ─────────────────────────────────────────
  server.registerTool(
    "playaos_list_members",
    {
      title: "List camp members",
      annotations: READS,
      description:
        "List members (profiles) for the camp. Filter by role (applicant/member/admin) or status (active/inactive/etc).",
      inputSchema: {
        role: z.enum(["applicant", "member", "admin"]).optional(),
        status: z.string().optional(),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("members:read", async (ctx) => {
          const members = await listProfiles(ctx.orgId, {
            role: input.role,
            status: input.status,
          });
          return { members };
        }),
      ),
  );

  // ─── playaos_get_member ───────────────────────────────────────────
  server.registerTool(
    "playaos_get_member",
    {
      title: "Get member profile",
      annotations: READS,
      description: "Get a single member profile by profile ID.",
      inputSchema: {
        memberId: z.string().uuid().describe("The member's profile ID (uuid)"),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("members:read", async (ctx) => {
          const member = await getProfileById(input.memberId, ctx.orgId);
          if (!member) throw new Error("Member not found");
          return { member };
        }),
      ),
  );

  // ─── playaos_list_dues ────────────────────────────────────────────
  server.registerTool(
    "playaos_list_dues",
    {
      title: "List dues payments and status",
      annotations: READS,
      description:
        "Returns dues_payments rows (with linked payment status) and the per-user dues status overview. " +
        "Pass eventId for one event's dues lines and participant balances, or year for the legacy camp year " +
        "(rejected with EVENT_REQUIRED when the year has several events; a year with no event returns only its " +
        "year-scoped lines, those with a null eventId). With neither, returns every dues line in the camp, annual " +
        "and event-attributed alike; each line carries its eventId (null for an annual line). The status overview " +
        "outside the event path is computed for the requested year, or with neither param for the camp's active camp year.",
      inputSchema: {
        userId: z.string().uuid().optional().describe("Filter to a single member"),
        ...eventScopeInput,
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("dues:read", async (ctx) => {
          const scope = await resolveOptionalToolEventScope(ctx.orgId, input);
          if (scope?.kind === "event") {
            const { listEventDuesStatus } = await import("@playa-os/portal-data/payments/event-dues-status");
            const [duesPayments, status] = await Promise.all([
              listEventDuesPayments(ctx.orgId, scope.event.id, { userId: input.userId }),
              listEventDuesStatus(ctx.orgId, scope.event.id, { userId: input.userId }),
            ]);
            return { scope: describeScope(scope), duesPayments, status };
          }
          const year = scope?.year;
          const [duesPayments, status] = await Promise.all([
            listDuesPayments(ctx.orgId, { userId: input.userId, year, annualOnly: scope?.kind === "annual" }),
            year === undefined
              ? resolveActiveDuesScope(ctx.orgId).then((active) =>
                  readActiveDuesStatus(ctx.orgId, active, input.userId),
                )
              : readAnnualDuesStatus(ctx.orgId, { userId: input.userId, year }),
          ]);
          return scope ? { scope: describeScope(scope), duesPayments, status } : { duesPayments, status };
        }),
      ),
  );

  // ─── playaos_list_applications ────────────────────────────────────
  server.registerTool(
    "playaos_list_applications",
    {
      title: "List applications",
      annotations: READS,
      description:
        "List camp applications with optional filters (status, event or year, virgin burner, has referral). " +
        "eventId selects one event's applications; a year with several events is rejected with EVENT_REQUIRED, and a " +
        "year with no event returns only that year's year-scoped applications (null eventId). With neither, lists " +
        "every application; each carries its eventId.",
      inputSchema: {
        status: z
          .enum([
            "draft",
            "pending",
            "invite_sent",
            "interview_scheduled",
            "interviewed",
            "approved",
            "waitlisted",
            "rejected",
          ])
          .optional(),
        ...eventScopeInput,
        virginBurner: z.boolean().optional(),
        hasReferral: z.boolean().optional(),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("applications:read", async (ctx) => {
          const { year, eventId, ...filters } = input;
          const scope = await resolveOptionalToolEventScope(ctx.orgId, { year, eventId });
          const applications = await listApplications(ctx.orgId, { ...filters, ...scopeQueryFilter(scope) });
          return scope ? { scope: describeScope(scope), applications } : { applications };
        }),
      ),
  );

  // ─── playaos_list_shifts ──────────────────────────────────────────
  server.registerTool(
    "playaos_list_shifts",
    {
      title: "List shifts and signups",
      annotations: READS,
      description:
        "List shifts with their type and current signups. Filter by date range, event or year, shift type, or " +
        "published-only. eventId selects one event's shifts; a year with several events is rejected with EVENT_REQUIRED, " +
        "and a year with no event returns only that year's year-scoped shifts (null eventId). With neither, lists " +
        "every shift; each carries its eventId.",
      inputSchema: {
        fromDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("YYYY-MM-DD"),
        toDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("YYYY-MM-DD"),
        ...eventScopeInput,
        shiftTypeId: z.string().uuid().optional(),
        publishedOnly: z.boolean().optional(),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("shifts:read", async (ctx) => {
          const { year, eventId, ...filters } = input;
          const scope = await resolveOptionalToolEventScope(ctx.orgId, { year, eventId });
          const shifts = await listShifts(ctx.orgId, { ...filters, ...scopeQueryFilter(scope) });
          return scope ? { scope: describeScope(scope), shifts } : { shifts };
        }),
      ),
  );

  // ─── playaos_get_org ──────────────────────────────────────────────
  server.registerTool(
    "playaos_get_org",
    {
      title: "Get camp configuration",
      annotations: READS,
      description:
        "Returns the camp's configuration: name, slug, plan, terminology overrides (settings), feature flags (features), " +
        "branding (logo URL, custom domain), and its events. Use an event's id as eventId on event-scoped tools. " +
        "activeEventId is the single event of the configured active camp year, or null when no year is active, " +
        "the year has no event, or it has several (then pass eventId explicitly).",
      inputSchema: {},
    },
    async () =>
      safeHandler(async () =>
        withScope("org:read", async (ctx) => {
          const org = await getOrgConfig(ctx.orgId);
          if (!org) throw new Error("Organization not found");
          const { getActiveYear } = await import("@playa-os/portal-data/queries/active-year");
          const [activeYear, orgEvents] = await Promise.all([getActiveYear(ctx.orgId), listEvents(ctx.orgId)]);
          const configuredActiveCampYear = activeYear?.year ?? null;
          const activeScope =
            configuredActiveCampYear === null
              ? undefined
              : await tryResolveToolEventScope(ctx.orgId, { year: configuredActiveCampYear });
          return {
            org: {
              ...org,
              configuredActiveCampYear,
              activeEventId: activeScope?.kind === "event" ? activeScope.event.id : null,
              events: orgEvents.map(({ id, name, slug, status, startDate, endDate }) => ({
                id,
                name,
                slug,
                status,
                startDate,
                endDate,
              })),
            },
          };
        }),
      ),
  );

  server.registerTool(
    "playaos_list_tags",
    {
      title: "List member tags",
      annotations: READS,
      description: "List member tags for the camp.",
      inputSchema: {},
    },
    async () =>
      safeHandler(async () => withScope("members:read", async (ctx) => ({ tags: await listMemberTags(ctx.orgId) }))),
  );

  server.registerTool(
    "playaos_list_groups",
    {
      title: "List member groups",
      annotations: READS,
      description: "List member groups (households/crews) for the camp.",
      inputSchema: {},
    },
    async () =>
      safeHandler(async () =>
        withScope("members:read", async (ctx) => {
          const { listGroups } = await import("@playa-os/portal-data/queries/member-groups-admin");
          return { groups: await listGroups(ctx.orgId) };
        }),
      ),
  );

  server.registerTool(
    "playaos_list_documents",
    {
      title: "List camp documents",
      annotations: READS,
      description:
        "List camp documents, optionally narrowed to one event (eventId) or legacy camp year. " +
        "A year with several events is rejected with EVENT_REQUIRED; a year with no event returns only its " +
        "year-scoped documents (null eventId). With neither, lists every document; each carries its eventId.",
      inputSchema: { ...eventScopeInput },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("documents:read", async (ctx) => {
          const scope = await resolveOptionalToolEventScope(ctx.orgId, input);
          const documents = await listDocuments(ctx.orgId, scopeQueryFilter(scope));
          return scope ? { scope: describeScope(scope), documents } : { documents };
        }),
      ),
  );

  server.registerTool(
    "playaos_get_document",
    {
      title: "Get a camp document",
      annotations: READS,
      description: "Get one camp document by ID.",
      inputSchema: { documentId: z.string().uuid() },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("documents:read", async (ctx) => {
          const document = await getDocumentById(input.documentId, ctx.orgId);
          if (!document) throw new Error("Document not found");
          return { document };
        }),
      ),
  );

  server.registerTool(
    "playaos_list_shelters",
    {
      title: "List shelters",
      annotations: READS,
      description:
        "List camp shelters. eventId lists the shelters placed in that event; year lists the legacy annual shelters " +
        "for that camp year (rejected with EVENT_REQUIRED when the year has several events). With neither, lists every year's annual shelters.",
      inputSchema: { ...eventScopeInput },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("members:read", async (ctx) => {
          const resolved = await resolveOptionalToolEventScope(ctx.orgId, input);
          // Only an explicit eventId reads event shelters; a year-only call stays on the annual rows,
          // matching playaos_create_shelter (shared rule: shelterToolScope).
          const scope = resolved && shelterToolScope(resolved, input);
          if (scope?.kind === "event") {
            return { scope: describeScope(scope), shelters: await listEventShelters(ctx.orgId, scope.event.id) };
          }
          const shelters = await listShelters(ctx.orgId, { year: scope?.year });
          return scope ? { scope: describeScope(scope), shelters } : { shelters };
        }),
      ),
  );

  server.registerTool(
    "playaos_get_shelter",
    {
      title: "Get a shelter",
      annotations: READS,
      description: "Get one shelter by ID.",
      inputSchema: { shelterId: z.string().uuid() },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("members:read", async (ctx) => {
          const shelter = await getShelterById(input.shelterId, ctx.orgId);
          if (!shelter) throw new Error("Shelter not found");
          return { shelter };
        }),
      ),
  );

  server.registerTool(
    "playaos_list_bikes",
    {
      title: "List bikes",
      annotations: READS,
      description: "List the camp bike fleet.",
      inputSchema: {},
    },
    async () =>
      safeHandler(async () => withScope("members:read", async (ctx) => ({ bikes: await listBikes(ctx.orgId) }))),
  );

  server.registerTool(
    "playaos_get_bike",
    {
      title: "Get a bike",
      annotations: READS,
      description:
        "Get one bike by UUID (`id` from list/create). Not the human-readable `bikeId` label used on create.",
      inputSchema: {
        id: z.string().uuid().describe("Bike row UUID from list/create. Not the human-readable bikeId."),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("members:read", async (ctx) => {
          const bike = await getBikeById(input.id, ctx.orgId);
          if (!bike) throw new Error("Bike not found");
          return { bike };
        }),
      ),
  );
}
