/**
 * Write/mutation MCP tools for PlayaOS.
 *
 * Each tool:
 *   1. Validates the API key + write scope via `withScope`
 *   2. Either calls a mutation helper from @playa-os/db or delegates to
 *      POST /api/v1/* on the portal for operations requiring Next.js context
 *   3. Returns a confirmation with the affected record ID(s)
 */

import type { McpServer } from "@modelcontextprotocol/server";
import {
  createBike,
  createDocument,
  createMemberTag,
  createShelter,
  getDuesStatus,
  getProfileById,
  updateApplicationStatus,
} from "@playa-os/db";
import { z } from "zod";

import { withScope } from "../auth.js";
import { safeHandler } from "../tool-helpers.js";
import { CREATES, READS, SENDS_EXTERNAL, UPDATES } from "./annotations.js";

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
  "spam",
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
      annotations: UPDATES,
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
      annotations: CREATES,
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
          // Routes through the SAME guard as the portal and REST surfaces (PLA-983).
          // The previous helper enforced only "shift exists" and "not a duplicate", so this
          // tool could book unpublished shifts, prior-year shifts, inactive members, shifts
          // that had already started, and dates outside the member's attendance window —
          // none of which the UI it fronts allows. Its capacity check also counted canceled
          // and waitlisted rows, reporting "full" while the shift still had room.
          //
          // Lazy import for the same reason as camp-write.ts: keeps `@playa-os/portal-data`
          // off the module-load path (external in the bundle, provided by the host), so the
          // base server still registers where portal-data is not resolvable.
          const { signUpMemberForShift } = await import("@playa-os/portal-data/shifts/signup-guards");
          const result = await signUpMemberForShift({
            orgId: ctx.orgId,
            targetProfileId: input.memberId,
            // An org API key has an org and scopes but NO profile, so there is no member
            // actor to attribute this to. null is the honest value; inventing one would put
            // a fabricated id in the audit column.
            actorProfileId: null,
            shiftId: input.shiftId,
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
      annotations: READS,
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

  // ─── playaos_send_email ───────────────────────────────────────────
  // Delegates to POST /api/v1/email/send on the portal so email rendering
  // (React Email + Resend/Brevo) stays server-side in Next.js context.
  server.registerTool(
    "playaos_send_email",
    {
      title: "Send a templated email to members",
      annotations: SENDS_EXTERNAL,
      description:
        "Send a Brevo-triggered templated email to one or more members by profile ID. templateKey must match a configured Brevo automation event name.",
      inputSchema: {
        memberIds: z.array(z.string().uuid()).min(1).describe("Profile IDs of recipients"),
        templateKey: z.string().min(1).describe("Brevo event name / template key"),
        variables: z.record(z.string(), z.unknown()).optional().describe("Optional template variables"),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("emails:write", async () => {
          const baseUrl = process.env.PLAYAOS_API_URL?.trim();
          if (!baseUrl) throw new Error("PLAYAOS_API_URL is not configured");

          const rawKey = process.env.PLAYAOS_API_KEY;
          if (!rawKey) throw new Error("PLAYAOS_API_KEY is not configured");

          const response = await fetch(new URL("/api/v1/email/send", baseUrl).href, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${rawKey}`,
            },
            body: JSON.stringify({
              memberIds: input.memberIds,
              templateKey: input.templateKey,
              variables: input.variables,
            }),
          });

          if (!response.ok) {
            const err = await response.json().catch(() => ({ error: response.statusText }));
            throw new Error(
              `Email send failed (${response.status}): ${(err as { error?: string }).error ?? response.statusText}`,
            );
          }

          return response.json() as Promise<{ sentCount: number; failedCount: number; recipients: unknown[] }>;
        }),
      ),
  );

  server.registerTool(
    "playaos_create_tag",
    {
      title: "Create a member tag",
      annotations: CREATES,
      description: "Create a member tag for the camp.",
      inputSchema: {
        name: z.string().min(1),
        description: z.string().optional(),
        color: z.string().optional(),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("members:write", async (ctx) => ({
          tag: await createMemberTag(ctx.orgId, {
            name: input.name,
            description: input.description ?? null,
            color: input.color ?? null,
          }),
        })),
      ),
  );

  server.registerTool(
    "playaos_create_group",
    {
      title: "Create a member group",
      annotations: CREATES,
      description: "Create a member group and designate a leader.",
      inputSchema: {
        name: z.string().min(1),
        leaderProfileId: z.string().uuid(),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("members:write", async (ctx) => {
          const { createGroupWithLeader } = await import("@playa-os/portal-data/queries/member-groups-admin");
          return {
            group: await createGroupWithLeader({
              orgId: ctx.orgId,
              name: input.name,
              leaderProfileId: input.leaderProfileId,
            }),
          };
        }),
      ),
  );

  server.registerTool(
    "playaos_create_document",
    {
      title: "Create a camp document",
      annotations: CREATES,
      description: "Create a camp document (content editor).",
      inputSchema: {
        name: z.string().min(1),
        documentType: z.enum(["required", "resource", "waiver", "culture_contract", "policy", "guide", "announcement"]),
        year: z.number().int(),
        description: z.string().optional(),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("documents:write", async (ctx) => ({
          document: await createDocument({
            orgId: ctx.orgId,
            name: input.name,
            documentType: input.documentType,
            year: input.year,
            description: input.description ?? null,
          }),
        })),
      ),
  );

  server.registerTool(
    "playaos_create_shelter",
    {
      title: "Create a shelter",
      annotations: CREATES,
      description: "Create a shelter owned by a member.",
      inputSchema: {
        ownerUserId: z.string().uuid(),
        shelterType: z.enum(["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"]),
        year: z.number().int(),
        name: z.string().optional(),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("members:write", async (ctx) => ({
          shelter: await createShelter(ctx.orgId, {
            ownerUserId: input.ownerUserId,
            shelterType: input.shelterType,
            year: input.year,
            name: input.name ?? null,
          }),
        })),
      ),
  );

  server.registerTool(
    "playaos_create_bike",
    {
      title: "Add a bike to the fleet",
      annotations: CREATES,
      description: "Create a camp-owned bike inventory row.",
      inputSchema: {
        bikeId: z.string().min(1).describe("Human-readable bike identifier (e.g. BIKE-001), not the row UUID"),
        typeId: z.string().uuid(),
        notes: z.string().optional(),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("members:write", async (ctx) => ({
          bike: await createBike({
            orgId: ctx.orgId,
            bikeId: input.bikeId,
            typeId: input.typeId,
            notes: input.notes ?? null,
          }),
        })),
      ),
  );
}
