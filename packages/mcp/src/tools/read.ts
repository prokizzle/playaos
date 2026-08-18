/**
 * Read-only MCP tools for PlayaOS.
 *
 * Each tool:
 *   1. Validates the API key + scope via `withScope`
 *   2. Calls a query helper from @playa-os/db with the resolved orgId
 *   3. Returns the result as JSON-serialized MCP content
 */

import type { McpServer } from "@modelcontextprotocol/server";
import {
  getBikeById,
  getDocumentById,
  getDuesStatus,
  getOrgConfig,
  getProfileById,
  getShelterById,
  listApplications,
  listBikes,
  listDocuments,
  listDuesPayments,
  listMemberTags,
  listProfiles,
  listShelters,
  listShifts,
} from "@playa-os/db";
import { z } from "zod";

import { withScope } from "../auth.js";
import { safeHandler } from "../tool-helpers.js";
import { READS } from "./annotations.js";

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
        "Returns dues_payments rows (with linked payment status) and the per-user dues status overview from the user_payment_status view.",
      inputSchema: {
        userId: z.string().uuid().optional().describe("Filter to a single member"),
        year: z.number().int().optional(),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("dues:read", async (ctx) => {
          const [duesPayments, status] = await Promise.all([
            listDuesPayments(ctx.orgId, { userId: input.userId, year: input.year }),
            getDuesStatus(ctx.orgId, { userId: input.userId, year: input.year }),
          ]);
          return { duesPayments, status };
        }),
      ),
  );

  // ─── playaos_list_applications ────────────────────────────────────
  server.registerTool(
    "playaos_list_applications",
    {
      title: "List applications",
      annotations: READS,
      description: "List camp applications with optional filters (status, year, virgin burner, has referral).",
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
        year: z.number().int().optional(),
        virginBurner: z.boolean().optional(),
        hasReferral: z.boolean().optional(),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("applications:read", async (ctx) => {
          const applications = await listApplications(ctx.orgId, input);
          return { applications };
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
        "List shifts with their type and current signups. Filter by date range, year, shift type, or published-only.",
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
        year: z.number().int().optional(),
        shiftTypeId: z.string().uuid().optional(),
        publishedOnly: z.boolean().optional(),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("shifts:read", async (ctx) => {
          const shifts = await listShifts(ctx.orgId, input);
          return { shifts };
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
        "Returns the camp's configuration: name, slug, plan, terminology overrides (settings), feature flags (features), and branding (logo URL, custom domain).",
      inputSchema: {},
    },
    async () =>
      safeHandler(async () =>
        withScope("org:read", async (ctx) => {
          const org = await getOrgConfig(ctx.orgId);
          if (!org) throw new Error("Organization not found");
          return { org };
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
      description: "List camp documents, optionally filtered by year.",
      inputSchema: { year: z.number().int().optional() },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("documents:read", async (ctx) => ({
          documents: await listDocuments(ctx.orgId, { year: input.year }),
        })),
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
      description: "List camp shelters, optionally filtered by year.",
      inputSchema: { year: z.number().int().optional() },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("members:read", async (ctx) => ({
          shelters: await listShelters(ctx.orgId, { year: input.year }),
        })),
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
