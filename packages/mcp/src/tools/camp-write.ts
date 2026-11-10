/**
 * Camp-admin WRITE MCP tools (Slice 2.3, ADR-057 / PLA-968). They act AS a
 * signed-in user against a camp they administer, and — unlike the read tools —
 * mutate camp data, so they add three protections on top of `withOrgAccount`:
 *
 *   1. **Write scope + per-account rate limit** via `withOrgAccountWrite`
 *      (`public:write`) + `consumeAccountWriteSlot` — a read-only token can't
 *      write, and a runaway agent is bounded per account.
 *   2. **CASL authorization** in-tool — `ability.can("update", "Member")` gates
 *      approval to admin-level roles (a plain member is rejected).
 *   3. **Per-action confirmation** — the first call returns a preview and does
 *      NOT mutate (nor bill the write budget); the model must re-call with
 *      `confirm: true` to apply. ADR-055 flagged that OAuth consent ≠ per-write
 *      confirmation, so high-trust mutations gate here, in the tool.
 *
 * The mutation is a thin adapter over `@playa-os/portal-data` domain logic
 * (`transitionApplicationForOrg`), which owns the transaction, the applicant→
 * member promotion, the plan/capacity check, and the audit log.
 */

import type { McpServer } from "@modelcontextprotocol/server";
import { dbAdmin } from "@playa-os/db";
import { z } from "zod";

import { sanitizeError } from "../tool-helpers.js";
import { type ToolResult, toolError, toolSuccess } from "../tool-results.js";
import { consumeAccountWriteSlot } from "./account-auth.js";
import { SENDS_EXTERNAL } from "./annotations.js";
import { EVENT_READ_ONLY_MESSAGE } from "./event-scope.js";
import { type OrgAccountWrite, withOrgAccountWrite } from "./org-account.js";
import { requiredAccountToolMeta } from "./security.js";

const ORG_SLUG_DESCRIPTION = "The camp's slug (from `playaos_my_camps`). Authorization uses your role in that camp.";
const NOT_AUTHORIZED = "Your role in this camp isn't allowed to approve members.";

/** Map a `transitionApplicationForOrg` failure code to a safe, user-facing message. */
function approveErrorMessage(code: TransitionErrorCode): string {
  switch (code) {
    case "event_read_only":
      return `${EVENT_READ_ONLY_MESSAGE}, so its applications can't be approved.`;
    case "capacity":
      return "This camp is at its member cap, so the application can't be approved. Free a slot or upgrade the plan first.";
    case "not_found":
      return "No pending application with that id exists in this camp.";
    case "invalid_transition":
      return "That application can't be approved — it may already have been decided.";
    case "conflict":
      return "That application changed while it was being approved. Please try again.";
    default:
      return "Couldn't approve the application. Please try again.";
  }
}

/**
 * The result type derived from the real fn via a type-level dynamic import — it
 * resolves to the shim under this package's tsconfig and to portal-data's real
 * signature under the host's, so it can't drift and needs no named-export import
 * (the erased `import(...)` type keeps portal-data off the module-load path).
 */
type ApproveResult = Awaited<
  ReturnType<typeof import("@playa-os/portal-data/applications/transition")["transitionApplicationForOrg"]>
>;

type TransitionErrorCode = Extract<ApproveResult, { ok: false }>["code"];

/**
 * A failed approval as tool error text. An archived event (ADR-128/132) is the same
 * `{ error, code: "EVENT_READ_ONLY" }` JSON envelope the other tools send, so an agent can tell
 * "read-only" apart from a retryable failure. A full event (playa-0i3qp.11.59) is the same envelope
 * with `EVENT_FULL`; every other code is plain copy.
 */
const ENVELOPE_CODES: Partial<Record<TransitionErrorCode, string>> = {
  event_read_only: "EVENT_READ_ONLY",
  event_full: "EVENT_FULL",
};

function approveErrorText(code: TransitionErrorCode, domainError: string): string {
  // A full event passes the domain's shared organizer copy (EventFullError.MESSAGE) through: it is
  // not retryable, and it names the remedies, the event waitlist among them (playa-0i3qp.11.59).
  const error = code === "event_full" ? domainError : approveErrorMessage(code);
  const envelope = ENVELOPE_CODES[code];
  return envelope ? JSON.stringify({ error, code: envelope }, null, 2) : error;
}

async function approveApplication(account: OrgAccountWrite, applicationId: string): Promise<ToolResult> {
  let result: ApproveResult;
  try {
    // Lazy import: keeps `@playa-os/portal-data` off the module-load path (it's
    // external in the bundle and provided by the host), so the base MCP server
    // registers/starts even where portal-data isn't resolvable — only executing
    // an approve requires it.
    const { transitionApplicationForOrg } = await import("@playa-os/portal-data/applications/transition");
    result = await transitionApplicationForOrg({
      db: dbAdmin,
      orgId: account.orgId,
      applicationId,
      to: "approved",
      actorProfileId: account.profileId,
      notify: true,
    });
  } catch (err) {
    return toolError(sanitizeError(err));
  }
  if (!result.ok) return toolError(approveErrorText(result.code, result.error));
  return toolSuccess({ ok: true, applicationId: result.value.applicationId, status: result.value.status });
}

export function registerCampWriteTools(server: McpServer): void {
  // ─── playaos_approve_member ───────────────────────────────────────
  server.registerTool(
    "playaos_approve_member",
    {
      title: "Approve a pending member application",
      annotations: SENDS_EXTERNAL,
      description:
        "Approve a pending application in a camp you administer, promoting the applicant to a member. Requires your account (a pk_user_* API key or an OAuth connector) with write access and an admin-level role in that camp. Two-step: call once to preview the pending approval, then re-call with `confirm: true` to apply it.",
      inputSchema: {
        orgSlug: z.string().trim().min(1).describe(ORG_SLUG_DESCRIPTION),
        applicationId: z.string().uuid().describe("The pending application to approve (applicant → member)."),
        confirm: z
          .boolean()
          .default(false)
          .describe("Set true to apply the approval. Omit or false to preview it without writing."),
      },
      _meta: requiredAccountToolMeta(),
    },
    (args, extra) =>
      withOrgAccountWrite(extra, args.orgSlug, (account: OrgAccountWrite): Promise<ToolResult> => {
        if (!account.ability.can("update", "Member")) return Promise.resolve(toolError(NOT_AUTHORIZED));

        if (!args.confirm) {
          // Preview — describe the pending action, mutate nothing, bill nothing.
          return Promise.resolve(
            toolSuccess({
              pending: true,
              action: "approve_member",
              orgSlug: account.orgSlug,
              applicationId: args.applicationId,
              note: "Re-call with confirm: true to approve this application (promotes the applicant to a member).",
            }),
          );
        }

        // Confirmed — bill one write slot, then apply the mutation.
        const limited = consumeAccountWriteSlot(account.supabaseUserId);
        if (limited) return Promise.resolve(limited);
        return approveApplication(account, args.applicationId);
      }),
  );
}
