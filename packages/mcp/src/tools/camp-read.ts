/**
 * Read-only camp-admin MCP tools (Slice 2.2, ADR-057 / PLA-967; packing/bins PLA-1209 /
 * ADR-092). They act AS a signed-in user against a camp they belong to (org
 * selected per-call via `orgSlug` — see `withOrgAccount`) and expose the camp's
 * member roster, shift schedule, and camp-composed packing list + packing bins.
 *
 * Authorization is CASL, evaluated in-tool: `withOrgAccount` resolves the
 * caller's role in the target camp and builds the org's ability, then each tool
 * checks `ability.can("read", <subject>)` before querying. This mirrors the
 * `/api/v1` domain — admins/super-admins can read the roster; a plain member
 * can read shifts but not the full member list. Packing/bins need membership
 * only (same as the portal member packing page — there is no Packing CASL
 * subject). All reads are org-scoped raw queries from `@playa-os/db`; the tools
 * shape the rows to a compact, PII-lean payload (no bios, photos, socials, or
 * per-signup user ids).
 */

import type { McpServer } from "@modelcontextprotocol/server";
import {
  getResolvedPackingList,
  listContainersWithCounts,
  listProfiles,
  listShifts,
  type PackingShelterScope,
  SHELTER_TYPES,
} from "@playa-os/db";
import { z } from "zod";

import { safeHandler } from "../tool-helpers.js";
import { type ToolResult, toolError } from "../tool-results.js";
import { READS } from "./annotations.js";
import {
  describeScope,
  type EventScopeParams,
  eventScopeInput,
  memberEventVisibility,
  resolveOptionalToolEventScope,
  resolveYearKeyedToolScope,
  scopeQueryFilter,
  type YearedToolEventScope,
  yearKeyedScopeInput,
} from "./event-scope.js";
import { type OrgAccount, withOrgAccount } from "./org-account.js";
import { requiredAccountToolMeta } from "./security.js";

const ORG_SLUG_DESCRIPTION = "The camp's slug (from `playaos_my_camps`). Authorization uses your role in that camp.";

const NOT_AUTHORIZED_MEMBERS = "Your role in this camp isn't allowed to read the member roster.";
const NOT_AUTHORIZED_SHIFTS = "Your role in this camp isn't allowed to read shifts.";

/** Bound each list payload so a large camp can't blow up the response (matches the `/api/v1` max page size). */
const LIST_LIMIT = 100;

/**
 * Resolve the year a camp packing read covers (ADR-132). Packing rows are year-keyed, so an event
 * selects its year and a year is read directly, even when several events share it. With neither
 * param it uses the camp's configured active year (portal packing parity), never the calendar year.
 */
async function resolveCampPackingScope(account: OrgAccount, params: EventScopeParams) {
  return resolveYearKeyedToolScope(account.orgId, params, memberEventVisibility(account.role));
}

/**
 * The shelters the packing shelter filter may read (playa-0i3qp.11.5.12). The year-keyed scope
 * answers "annual" for any year-only call, even a year with events, so a year-only call is resolved
 * again here: one event is that event, a year with no event is the annual year, and a year shared by
 * several events names no one event, so the filter reads no assignment.
 *
 * The re-resolved event gets the caller's visibility check, as an explicit `eventId` does: a
 * non-admin whose year's sole event is a draft reads no assignment from it.
 */
async function packingShelterScope(account: OrgAccount, scope: YearedToolEventScope): Promise<PackingShelterScope> {
  if (scope.kind === "event") return { kind: "event", eventId: scope.event.id };
  const { resolveEventScope } = await import("@playa-os/portal-data/org/event-scope");
  const resolution = await resolveEventScope({ orgId: account.orgId, year: scope.year });
  if (resolution.status === "event") {
    const { isEventVisible } = memberEventVisibility(account.role);
    if (isEventVisible && !isEventVisible(resolution.event)) return { kind: "none" };
    return { kind: "event", eventId: resolution.event.id };
  }
  if (resolution.status === "annual") return { kind: "annual", year: resolution.year };
  return { kind: "none" };
}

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
    eventId: s.eventId,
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
        "List the shift schedule of a camp you belong to, with each shift's type, its eventId, and how many people " +
        "have signed up. Pass eventId for one event's shifts, or year for the legacy camp year (rejected with " +
        "EVENT_REQUIRED when the year has several events; a year with no event returns only its year-scoped " +
        "shifts). With neither, lists the whole schedule. Requires your account (a pk_user_* API key or an OAuth " +
        "connector) and membership in that camp. Returns up to 100 shifts.",
      inputSchema: { orgSlug: z.string().trim().min(1).describe(ORG_SLUG_DESCRIPTION), ...eventScopeInput },
      _meta: requiredAccountToolMeta(),
    },
    (args, extra) =>
      withOrgAccount(extra, args.orgSlug, (account: OrgAccount): Promise<ToolResult> => {
        if (!account.ability.can("read", "Shift")) return Promise.resolve(toolError(NOT_AUTHORIZED_SHIFTS));
        return safeHandler(async () => {
          const scope = await resolveOptionalToolEventScope(
            account.orgId,
            { year: args.year, eventId: args.eventId },
            memberEventVisibility(account.role),
          );
          const shifts = await listShifts(account.orgId, { ...scopeQueryFilter(scope), limit: LIST_LIMIT });
          return scope
            ? { scope: describeScope(scope), shifts: shifts.map(shapeShift) }
            : { shifts: shifts.map(shapeShift) };
        });
      }),
  );

  // ─── playaos_camp_packing_list ────────────────────────────────────
  // Same composed view as playaos_my_packing_list, but with this camp's layer
  // (camp adds / org hides / camp overrides) merged in. Membership via
  // withOrgAccount is the only gate — mirrors portal /member/packing.
  server.registerTool(
    "playaos_camp_packing_list",
    {
      title: "Camp packing list",
      annotations: READS,
      description:
        "Your packing list for a camp you belong to: curated base + joined sources + your items + that camp's " +
        "added/hidden/override layer, with your have/need/packed/camp_has status and container placement on each. " +
        "Pass `orgSlug` from playaos_my_camps — a wrong camp is refused. Unlike playaos_my_packing_list this " +
        "includes camp-added rows. Pass eventId or year to pick the camp year; with neither it uses the camp's " +
        "active camp year. Requires personal account (pk_user_* or OAuth).",
      inputSchema: {
        orgSlug: z.string().trim().min(1).describe(ORG_SLUG_DESCRIPTION),
        ...yearKeyedScopeInput,
        shelter: z.enum(SHELTER_TYPES).optional(),
      },
      _meta: requiredAccountToolMeta(),
    },
    (args, extra) =>
      withOrgAccount(
        extra,
        args.orgSlug,
        (account: OrgAccount): Promise<ToolResult> =>
          safeHandler(async () => {
            const scope = await resolveCampPackingScope(account, { year: args.year, eventId: args.eventId });
            const { year } = scope;
            const items = await getResolvedPackingList({
              supabaseUserId: account.supabaseUserId,
              orgId: account.orgId,
              year,
              shelterScope: await packingShelterScope(account, scope),
              shelter: args.shelter ?? null,
            });
            return { orgSlug: account.orgSlug, scope: describeScope(scope), items, year, total: items.length };
          }),
      ),
  );

  // ─── playaos_camp_bins ────────────────────────────────────────────
  // Waffles exposed pack_bins over camp MCP; PlayaOS packing containers are the
  // same bags/totes (account-owned). The tool still takes orgSlug so a caller
  // without a profile in that camp is denied before any data is returned.
  server.registerTool(
    "playaos_camp_bins",
    {
      title: "Camp packing bins",
      annotations: READS,
      description:
        "List the packing bins (bags/totes/boxes) you use when packing for a camp you belong to, with how many " +
        "items are placed in each for the year. Bins are account-owned; `orgSlug` confirms membership (wrong-camp " +
        "calls are refused). Size and description are freeform. Pass eventId or year to pick the camp year; with " +
        "neither it uses the camp's active camp year. " +
        "Requires personal account (pk_user_* or OAuth).",
      inputSchema: {
        orgSlug: z.string().trim().min(1).describe(ORG_SLUG_DESCRIPTION),
        ...yearKeyedScopeInput,
      },
      _meta: requiredAccountToolMeta(),
    },
    (args, extra) =>
      withOrgAccount(
        extra,
        args.orgSlug,
        (account: OrgAccount): Promise<ToolResult> =>
          safeHandler(async () => {
            const scope = await resolveCampPackingScope(account, { year: args.year, eventId: args.eventId });
            const { year } = scope;
            const rows = await listContainersWithCounts(account.supabaseUserId, year);
            return {
              orgSlug: account.orgSlug,
              scope: describeScope(scope),
              year,
              bins: rows.map((row) => ({
                id: row.id,
                name: row.name,
                type: row.type,
                size: row.size,
                description: row.notes,
                itemCount: row.itemCount,
              })),
            };
          }),
      ),
  );
}
