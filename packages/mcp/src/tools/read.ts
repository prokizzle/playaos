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
  getDuesStatus,
  getOrgConfig,
  getProfileById,
  listApplications,
  listDuesPayments,
  listProfiles,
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
}
