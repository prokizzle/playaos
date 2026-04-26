/**
 * Write/mutation MCP tools for PlayaOS.
 *
 * Each tool:
 *   1. Validates the API key + write scope via `withScope`
 *   2. Either calls a mutation helper from @playa-os/db with the resolved
 *      orgId, or (for stubs) throws NotImplementedError so the message is
 *      exposed verbatim to AI clients
 *   3. Returns a confirmation with the affected record ID(s)
 */

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getDuesStatus, getProfileById, signupForShift, updateApplicationStatus } from "@playa-os/db";
import { z } from "zod";

import { withScope } from "../auth.js";
import { NotImplementedError, safeHandler } from "../tool-helpers.js";

/** Application statuses settable via the MCP write tool. */
const APPLICATION_STATUSES = [
  "draft",
  "pending",
  "invite_sent",
  "interview_scheduled",
  "interviewed",
  "approved",
  "waitlisted",
  "rejected",
] as const;

/** Roles allowed by the shift_signups_role_check DB constraint. */
const SHIFT_ROLES = [
  "lead",
  "grill_master",
  "batter_maker",
  "fluffer",
  "volunteer",
  "water",
  "pump_trucks",
  "placement",
  "power_hookup",
  "burn_barrel",
  "compost_recycling",
] as const;

export function registerWriteTools(server: McpServer): void {
  // ─── playaos_update_application ───────────────────────────────────
  server.registerTool(
    "playaos_update_application",
    {
      title: "Update application status",
      description: "Approve, reject, waitlist, or otherwise update the status of a camp application.",
      inputSchema: {
        applicationId: z.string().uuid().describe("The application ID (uuid)"),
        status: z.enum(APPLICATION_STATUSES).describe("New status for the application"),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("applications:write", async (ctx) => {
          const result = await updateApplicationStatus(ctx.orgId, input.applicationId, input.status);
          return { application: result };
        }),
      ),
  );

  // ─── playaos_signup_shift ─────────────────────────────────────────
  server.registerTool(
    "playaos_signup_shift",
    {
      title: "Sign a member up for a shift",
      description:
        "Atomically sign a member up for a shift. Throws if the shift is full, the member is already signed up, or the shift doesn't exist in this org.",
      inputSchema: {
        shiftId: z.string().uuid().describe("The shift ID (uuid)"),
        memberId: z.string().uuid().describe("The member's profile ID (uuid)"),
        role: z.enum(SHIFT_ROLES).optional().describe("Role for the signup (defaults to 'volunteer')"),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("shifts:write", async (ctx) => {
          const result = await signupForShift({
            orgId: ctx.orgId,
            shiftId: input.shiftId,
            userId: input.memberId,
            role: input.role,
          });
          return { signup: result };
        }),
      ),
  );

  // ─── playaos_collect_dues ─────────────────────────────────────────
  server.registerTool(
    "playaos_collect_dues",
    {
      title: "Initiate dues collection",
      description:
        "Look up a member's dues status and return a payment link they can use to pay. Dues email reminders are handled by a third-party service; this tool provides the payment URL for the member to self-serve.",
      inputSchema: {
        memberId: z.string().uuid().describe("The member's profile ID (uuid)"),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("dues:write", async (ctx) => {
          const member = await getProfileById(input.memberId, ctx.orgId);
          if (!member) throw new Error("Member not found");

          const baseUrl = process.env.PLAYAOS_API_URL?.trim();
          if (!baseUrl) throw new Error("PLAYAOS_API_URL is not configured");

          const duesStatus = await getDuesStatus(ctx.orgId, { userId: input.memberId });

          return {
            memberId: member.id,
            memberName: member.name,
            email: member.email,
            duesStatus,
            paymentLink: new URL("/member/pay-dues", baseUrl).href,
          };
        }),
      ),
  );

  // ─── playaos_send_email (stub) ────────────────────────────────────
  // Email sending uses Resend/Brevo with templates rendered from Sanity CMS.
  // Both pipelines currently require Next.js context. Direct MCP support
  // is deferred until those are extracted into a portable email service.
  server.registerTool(
    "playaos_send_email",
    {
      title: "Send a templated email to a member",
      description: "Send a templated email to one or more members. (Not yet implemented in v1 — tracked separately.)",
      inputSchema: {
        memberIds: z.array(z.string().uuid()).min(1),
        templateKey: z.string().min(1),
        variables: z.record(z.string(), z.unknown()).optional(),
      },
    },
    async () =>
      safeHandler(async () =>
        withScope("emails:write", async () => {
          throw new NotImplementedError("playaos_send_email is not yet implemented in this MCP version");
        }),
      ),
  );
}
