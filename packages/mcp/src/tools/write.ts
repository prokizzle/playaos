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
  createMemberTag,
  dbAdmin,
  getProfileById,
  listEventParticipations,
  updateApplicationStatus,
} from "@playa-os/db";
import { z } from "zod";

import { withScope } from "../auth.js";
import { safeHandler } from "../tool-helpers.js";
import { CREATES, READS, SENDS_EXTERNAL, UPDATES } from "./annotations.js";
import { readActiveDuesStatus, readAnnualDuesStatus, resolveActiveDuesScope } from "./annual-dues-status.js";
import {
  describeScope,
  EventScopeError,
  eventScopeInput,
  resolveOptionalToolEventScope,
  resolveYearedToolEventScope,
  shelterToolScope,
  type ToolEventScope,
  type YearedToolEventScope,
} from "./event-scope.js";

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

/**
 * portal-data `ANNUAL_EVENT_SHIFT` (shifts/signup-guards). Mirrored, not imported: portal-data is
 * external to this bundle. `write.test.ts` asserts the two strings are equal.
 */
export const ANNUAL_EVENT_SHIFT_MESSAGE = "This shift belongs to an event. Choose the event to sign up for it";

/**
 * The annual-path refusal of an event's shift (playa-0i3qp.11.27), as the `VALIDATION` envelope
 * the tool description advertises, or undefined for any other error. The guard throws a host-side
 * portal-infra `ValidationError` (name `ActionError`, a different module copy), which
 * `safeHandler` would sanitize to "Internal error", so it is matched by name, code and message.
 * Only this refusal: other `ActionError`s keep the sanitizer.
 */
function annualEventShiftRefusal(err: unknown, year: number): EventScopeError | undefined {
  if (!(err instanceof Error) || err.name !== "ActionError") return undefined;
  if ((err as { code?: unknown }).code !== "VALIDATION" || err.message !== ANNUAL_EVENT_SHIFT_MESSAGE) return undefined;
  return new EventScopeError(err.message, "VALIDATION", { year });
}

export function registerWriteTools(server: McpServer): void {
  // ─── playaos_update_application ───────────────────────────────────
  server.registerTool(
    "playaos_update_application",
    {
      title: "Update application status",
      annotations: UPDATES,
      description:
        "Approve, reject, waitlist, or otherwise update the status of a camp application. An application on an " +
        "archived event is read-only and fails with EVENT_READ_ONLY.",
      inputSchema: {
        applicationId: z.string().uuid().describe("The application ID (uuid)"),
        status: z.enum(APPLICATION_STATUSES).describe("New status for the application"),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("applications:write", async (ctx) => {
          const result = await updateWritableApplicationStatus(ctx.orgId, input.applicationId, input.status);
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
        "Atomically sign a member up for a shift. Throws if the shift is full, the member is already signed up, or the shift doesn't exist in this org. " +
        "Pass eventId (or a year matching one event) for an event's shift; with neither, the active camp year is used, which fails with EVENT_REQUIRED when it has several events. " +
        "On a year with no event only event-less shifts can be booked: an event's shift is refused with VALIDATION. An archived event is read-only: the tool fails with EVENT_READ_ONLY.",
      inputSchema: {
        shiftId: z.string().uuid().describe("The shift ID (uuid)"),
        memberId: z.string().uuid().describe("The member's profile ID (uuid)"),
        role: z.enum(SHIFT_ROLES).optional().describe("Role for the signup (defaults to 'volunteer')"),
        ...eventScopeInput,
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
          //
          // The scope is resolved here, once, and passed to the guard (ADR-132, playa-0i3qp.11.27):
          // an event binds every read and the signup to it, and a year with no event books only
          // that year's event-less shifts. The guard never re-reads the active year.
          const scope = await resolveYearedToolEventScope(
            ctx.orgId,
            { year: input.year, eventId: input.eventId },
            { access: "write", defaultToActiveYear: true },
          );
          const { signUpMemberForShift } = await import("@playa-os/portal-data/shifts/signup-guards");
          const result = await signUpMemberForShift({
            ...(scope.kind === "event" ? { eventId: scope.event.id } : { annualYear: scope.year }),
            orgId: ctx.orgId,
            targetProfileId: input.memberId,
            // An org API key has an org and scopes but NO profile, so there is no member
            // actor to attribute this to. null is the honest value; inventing one would put
            // a fabricated id in the audit column.
            actorProfileId: null,
            shiftId: input.shiftId,
            role: input.role,
          }).catch((err: unknown) => {
            throw annualEventShiftRefusal(err, scope.year) ?? err;
          });
          return { scope: describeScope(scope), signup: result };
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
        "Look up a member's dues status and return a payment link they can use to pay. Pass eventId for one event's " +
        "balance, or year for the legacy camp year (rejected with EVENT_REQUIRED when the year has several events); " +
        "outside the event path the status is computed for the requested year, or with neither param for the camp's active camp year. Dues email reminders are handled by a third-party service; " +
        "this tool provides the payment URL for the member to self-serve.",
      inputSchema: {
        memberId: z.string().uuid().describe("The member's profile ID (uuid)"),
        ...eventScopeInput,
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("dues:write", async (ctx) => {
          const member = await getProfileById(input.memberId, ctx.orgId);
          if (!member) throw new Error("Member not found");

          const baseUrl = process.env.PLAYAOS_API_URL?.trim();
          if (!baseUrl) throw new Error("PLAYAOS_API_URL is not configured");

          const requested = await resolveOptionalToolEventScope(ctx.orgId, {
            year: input.year,
            eventId: input.eventId,
          });
          // One scope for both the balance and the checkout link: with neither param the active
          // year's event (playa-0i3qp.29), so the link never charges a different ledger.
          let scope: ToolEventScope | YearedToolEventScope | undefined = requested;
          let duesStatus: unknown;
          if (!requested) {
            const active = await resolveActiveDuesScope(ctx.orgId);
            scope = active;
            duesStatus = await readActiveDuesStatus(ctx.orgId, active, input.memberId);
          } else if (requested.kind === "event") {
            const { listEventDuesStatus } = await import("@playa-os/portal-data/payments/event-dues-status");
            duesStatus = await listEventDuesStatus(ctx.orgId, requested.event.id, { userId: input.memberId });
          } else {
            duesStatus = await readAnnualDuesStatus(ctx.orgId, { userId: input.memberId, year: requested.year });
          }

          return {
            memberId: member.id,
            memberName: member.name,
            email: member.email,
            ...(scope ? { scope: describeScope(scope) } : {}),
            duesStatus,
            paymentLink: duesPaymentLink(baseUrl, scope),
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
      description:
        "Create a camp document (content editor). Send eventId to attach it to one event, or year for the legacy " +
        "camp year (resolved to that year's event when it has exactly one; rejected with EVENT_REQUIRED when it has several). One of the two is required. " +
        "An archived event is read-only: the tool fails with EVENT_READ_ONLY.",
      inputSchema: {
        name: z.string().min(1),
        documentType: z.enum(["required", "resource", "waiver", "culture_contract", "policy", "guide", "announcement"]),
        ...eventScopeInput,
        description: z.string().optional(),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("documents:write", async (ctx) => {
          const scope = await resolveYearedToolEventScope(
            ctx.orgId,
            { year: input.year, eventId: input.eventId },
            { access: "write" },
          );
          // Re-checks the event in-transaction; the write-mode resolve above is the fast-fail.
          const { createDocumentChecked } = await import("@playa-os/portal-data/documents/create-checked");
          const document = await withDomainNotFound(() =>
            createDocumentChecked({
              orgId: ctx.orgId,
              name: input.name,
              documentType: input.documentType,
              year: scope.year,
              eventId: scope.kind === "event" ? scope.event.id : null,
              description: input.description ?? null,
            }),
          );
          return { scope: describeScope(scope), document };
        }),
      ),
  );

  server.registerTool(
    "playaos_create_shelter",
    {
      title: "Create a shelter",
      annotations: CREATES,
      description:
        "Create a shelter owned by a member. Send year for the legacy camp year: the shelter is the year-scoped " +
        "(annual) row that the admin shelters table and playaos_get_shelter manage. A year with several events is " +
        "rejected with EVENT_REQUIRED. Send eventId only to place the shelter in that event explicitly (the owner " +
        "must participate in it); event shelters are listed by playaos_list_shelters with eventId and are not yet " +
        "editable through the annual shelter tools. One of the two is required. An archived event, or a year whose " +
        "only event is archived, is read-only: the tool fails with EVENT_READ_ONLY.",
      inputSchema: {
        ownerUserId: z.string().uuid(),
        shelterType: z.enum(["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"]),
        ...eventScopeInput,
        name: z.string().optional(),
      },
    },
    async (input) =>
      safeHandler(async () =>
        withScope("members:write", async (ctx) => {
          const params = { year: input.year, eventId: input.eventId };
          // Write access before the annual rewrite: a year whose only event is archived is refused,
          // not moved to that year's annual rows (ADR-132).
          const resolved = await resolveYearedToolEventScope(ctx.orgId, params, { access: "write" });
          const scope = shelterToolScope(resolved, params);
          if (scope.kind === "event") await assertEventParticipant(ctx.orgId, scope.event.id, input.ownerUserId);
          // Re-checks the event in-transaction, after the owner profile (lock order).
          const { createShelterChecked } = await import("@playa-os/portal-data/shelters/create-checked");
          const shelter = await withDomainNotFound(() =>
            createShelterChecked(
              ctx.orgId,
              {
                ownerUserId: input.ownerUserId,
                shelterType: input.shelterType,
                year: scope.year,
                eventId: scope.kind === "event" ? scope.event.id : null,
                name: input.name ?? null,
              },
              // A year-only create stores an annual row, but the year's event is still checked in
              // the transaction, so an archive committed after the resolve refuses it (ADR-132).
              { writableEventId: resolved.kind === "event" ? resolved.event.id : null },
            ),
          );
          return { scope: describeScope(scope), shelter };
        }),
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

/**
 * The member's checkout link. On the event path it names the event (the portal reads `eventId`
 * from the query before the saved event preference), so checkout matches the returned balance.
 */
function duesPaymentLink(baseUrl: string, scope: ToolEventScope | YearedToolEventScope | undefined): string {
  const url = new URL("/member/pay-dues", baseUrl);
  if (scope?.kind === "event") url.searchParams.set("eventId", scope.event.id);
  return url.href;
}

/**
 * Set an application's status unless its event is archived, in one transaction in lock-lattice
 * order (context/knowledge/patterns/event-row-lock-order.md): org FOR KEY SHARE, the application
 * row FOR NO KEY UPDATE, the event FOR SHARE, then the UPDATE. An archive cannot land between the
 * check and the write. A status-only UPDATE changes no profile foreign key, so no profile lock.
 *
 * Lazy imports: both modules are portal-data modules bundled for the stdio CLI (tsdown.config.ts),
 * loaded only when this tool runs.
 */
async function updateWritableApplicationStatus(
  orgId: string,
  applicationId: string,
  status: (typeof APPLICATION_STATUSES)[number],
): Promise<Awaited<ReturnType<typeof updateApplicationStatus>>> {
  const [{ lockApplicationForEventWrite }, { assertEventWritable }] = await Promise.all([
    import("@playa-os/portal-data/applications/event-write-lock"),
    import("@playa-os/portal-data/org/event-writable"),
  ]);
  return dbAdmin.transaction(async (tx) => {
    const application = await lockApplicationForEventWrite(tx, orgId, applicationId);
    if (!application) throw new Error("Application not found");
    await assertEventWritable(tx, orgId, application.eventId);
    return updateApplicationStatus(orgId, applicationId, status, tx);
  });
}

/**
 * An event shelter's owner must participate in that event (`shelters_owner_participant_same_event_fkey`).
 * Checked first so the caller gets a clear error rather than a sanitized FK violation.
 */
/**
 * Run a portal-data checked writer (playa-0i3qp.11.2.43) and answer its not-found as the NOT_FOUND
 * envelope, keeping the domain message ("Owner not found: <id>", "Event not found: <id>"), which
 * names only ids the caller sent. Matched by name and code, not `instanceof`, as in tool-helpers:
 * portal-data is external to this bundle. Without this the sanitizer answers "Internal error".
 */
async function withDomainNotFound<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    const { name, code, message } = err as { name?: unknown; code?: unknown; message?: unknown };
    if (name === "ActionError" && code === "NOT_FOUND" && typeof message === "string") {
      throw new EventScopeError(message, "NOT_FOUND");
    }
    throw err;
  }
}

async function assertEventParticipant(orgId: string, eventId: string, profileId: string): Promise<void> {
  const participations = await listEventParticipations(orgId, eventId);
  if (!participations.some((p) => p.profileId === profileId)) {
    throw new EventScopeError(`Member ${profileId} does not participate in event ${eventId}`, "VALIDATION", {
      fields: { ownerUserId: "Not a participant in eventId" },
    });
  }
}
