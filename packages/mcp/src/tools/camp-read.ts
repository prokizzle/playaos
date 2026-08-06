/**
 * Read-only camp-admin MCP tools (Slice 2.2, ADR-057 / PLA-967). They act AS a
 * signed-in user against a camp they belong to (org selected per-call via
 * `orgSlug` — see `withOrgAccount`) and expose the camp's member roster and
 * shift schedule.
 *
 * Authorization is CASL, evaluated in-tool: `withOrgAccount` resolves the
 * caller's role in the target camp and builds the org's ability, then each tool
 * checks `ability.can("read", <subject>)` before querying. This mirrors the
 * `/api/v1` domain — admins/super-admins can read the roster; a plain member
 * can read shifts but not the full member list. All reads are org-scoped raw
 * queries from `@playa-os/db`; the tools shape the rows to a compact,
 * PII-lean payload (no bios, photos, socials, or per-signup user ids).
 */

import type { McpServer } from "@modelcontextprotocol/server";
import { listProfiles, listShifts } from "@playa-os/db";
import { z } from "zod";

import { safeHandler } from "../tool-helpers.js";
import { type ToolResult, toolError } from "../tool-results.js";
import { READS } from "./annotations.js";
import { type OrgAccount, withOrgAccount } from "./org-account.js";
import { requiredAccountToolMeta } from "./security.js";

const ORG_SLUG_DESCRIPTION = "The camp's slug (from `playaos_my_camps`). Authorization uses your role in that camp.";

const NOT_AUTHORIZED_MEMBERS = "Your role in this camp isn't allowed to read the member roster.";
const NOT_AUTHORIZED_SHIFTS = "Your role in this camp isn't allowed to read shifts.";

/** Bound each list payload so a large camp can't blow up the response (matches the `/api/v1` max page size). */
const LIST_LIMIT = 100;

type ProfileRow = Awaited<ReturnType<typeof listProfiles>>[number];
type ShiftRow = Awaited<ReturnType<typeof listShifts>>[number];

/** Compact, PII-lean member shape (mirrors the `/api/v1` member summary, minus bio/photo/socials). */
function shapeMember(m: ProfileRow) {
  return {
    id: m.id,
    name: m.name,
    firstName: m.firstName,
    lastName: m.lastName,
    email: m.email,
    role: m.role,
    status: m.status,
    playaName: m.playaName,
    yearJoined: m.yearJoined,
  };
}

/** Compact shift shape: type name + a signup count, never the signed-up user ids. */
function shapeShift(s: ShiftRow) {
  return {
    id: s.id,
    shiftDate: s.shiftDate,
    year: s.year,
    startTime: s.startTime,
    endTime: s.endTime,
    maxSlots: s.maxSlots,
    isPublished: s.isPublished,
    shiftType: s.shiftType?.name ?? null,
    signupCount: s.shiftSignups.length,
  };
}

export function registerCampReadTools(server: McpServer): void {
  // ─── playaos_camp_members ─────────────────────────────────────────
  server.registerTool(
    "playaos_camp_members",
    {
      title: "List camp members",
      annotations: READS,
      description:
        "List the members (roster) of a camp you belong to. Requires your account (a pk_user_* API key or an OAuth connector) and a role permitted to read the member roster in that camp. Returns up to 100 members.",
      inputSchema: { orgSlug: z.string().trim().min(1).describe(ORG_SLUG_DESCRIPTION) },
      _meta: requiredAccountToolMeta(),
    },
    (args, extra) =>
      withOrgAccount(extra, args.orgSlug, (account: OrgAccount): Promise<ToolResult> => {
        if (!account.ability.can("read", "Member")) return Promise.resolve(toolError(NOT_AUTHORIZED_MEMBERS));
        return safeHandler(async () => {
          const members = await listProfiles(account.orgId, { limit: LIST_LIMIT });
          return { members: members.map(shapeMember) };
        });
      }),
  );

  // ─── playaos_camp_shifts ──────────────────────────────────────────
  server.registerTool(
    "playaos_camp_shifts",
    {
      title: "List camp shifts",
      annotations: READS,
      description:
        "List the shift schedule of a camp you belong to, with each shift's type and how many people have signed up. Requires your account (a pk_user_* API key or an OAuth connector) and membership in that camp. Returns up to 100 shifts.",
      inputSchema: { orgSlug: z.string().trim().min(1).describe(ORG_SLUG_DESCRIPTION) },
      _meta: requiredAccountToolMeta(),
    },
    (args, extra) =>
      withOrgAccount(extra, args.orgSlug, (account: OrgAccount): Promise<ToolResult> => {
        if (!account.ability.can("read", "Shift")) return Promise.resolve(toolError(NOT_AUTHORIZED_SHIFTS));
        return safeHandler(async () => {
          const shifts = await listShifts(account.orgId, { limit: LIST_LIMIT });
          return { shifts: shifts.map(shapeShift) };
        });
      }),
  );
}
