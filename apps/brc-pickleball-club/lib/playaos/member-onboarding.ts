import "server-only";
import * as Sentry from "@sentry/nextjs";
import type { MemberRequestAudit } from "./request-audit";
import { z } from "zod";
import { ApiClientError, type EventScopeParams, type MemberBootstrap } from "@playaos/api-client";
import type { MemberOnboardingActions } from "@playaos/ui-kit";
import type { OnboardingActionResult } from "@playaos/ui";
import { readMemberCamp, readMemberCampYear, type BrcMemberContext } from "./member-context";
import type { MemberShellScope } from "./event-selection";
import { StaleScopeError } from "./stale-scope";

const id = z.string().uuid();
const text = z.string().trim().max(200);
const transport = z.enum(["personal_vehicle", "rv", "burner_bus", "rideshare", "other", "burner_air", "private_plane"]);
const profile = z
  .object({
    first_name: text.min(1),
    last_name: text.min(1),
    phone: text,
    emergency_contact_name: text,
    emergency_contact_phone: text,
    dietary_restrictions: z.array(z.string().max(100)).max(50).optional(),
    tshirt_size: text.optional(),
    transport_mode: transport,
  })
  .strict();
const shelterType = z.enum(["rv", "shiftpod", "tent", "hexayurt", "other", "car", "truck", "van", "trailer"]);
const tent = z
  .object({
    name: z.string().trim().max(100),
    shelter_type: shelterType,
    max_occupants: z.number().int().min(1).max(100),
    hasSpaceForOthers: z.boolean().optional(),
  })
  .strict();
const rv = z
  .object({
    name: z.string().trim().max(100),
    rv_length_ft: z.number().int().min(10).max(50),
    rv_amperage: z.union([z.literal(30), z.literal(50)]),
    max_occupants: z.number().int().min(1).max(100),
    rv_dues_payer_user_id: id.nullable(),
    mate_user_ids: z.array(id).max(99),
    hasSpaceForOthers: z.boolean().optional(),
    askingPrice: z.number().min(0).max(1_000_000).nullable().optional(),
  })
  .strict();

/**
 * The member's preparation snapshot for the shell's selected event (playa-0i3qp.11.109), else the
 * configured camp year. An event answers for its own year, so only the unscoped read is held to the
 * configured one.
 */
export async function readMemberOnboarding(ctx: BrcMemberContext, scope?: MemberShellScope) {
  const [snapshot, configuredYear] = await Promise.all([
    ctx.client.members.bootstrap(scope),
    scope ? undefined : readMemberCampYear(ctx),
  ]);
  const year = configuredYear ?? snapshot.year;
  if (snapshot.year !== year || snapshot.gates.year !== year || snapshot.profile.id !== ctx.claims.profileId)
    throw new Error("Onboarding does not match your camp profile and year.");
  return snapshot;
}

/**
 * The scope a preparation page rendered (playa-0i3qp.11.109): its snapshot's event and year, or the
 * annual year. The page binds it into every action and reload, so a form writes under the scope it
 * showed even when another tab has since selected a different event in the shared cookie.
 */
export const renderedScopeSchema = z
  .object({ year: z.number().int().min(2000).max(2100), eventId: id.optional() })
  .strict();
export type RenderedScope = z.infer<typeof renderedScopeSchema>;

export function renderedScope(snapshot: MemberBootstrap): RenderedScope {
  return snapshot.eventId ? { year: snapshot.year, eventId: snapshot.eventId } : { year: snapshot.year };
}

/** API answers that mean the rendered scope is gone or no longer this member's to use. */
const STALE_STATUSES = new Set([400, 403, 404, 409]);

function apiScope(scope: RenderedScope): EventScopeParams {
  return scope.eventId ? { eventId: scope.eventId, year: scope.year } : { year: scope.year };
}

/**
 * Re-read the snapshot for the scope a page rendered. The client value only selects among scopes:
 * the member-token read decides whether this member may use it, and a scope that no longer resolves
 * to the same event and year is refused as stale rather than redirected to another one.
 */
export async function readRenderedOnboarding(
  ctx: BrcMemberContext,
  rendered: unknown,
): Promise<{ snapshot: MemberBootstrap; scope: RenderedScope }> {
  const parsed = renderedScopeSchema.safeParse(rendered);
  if (!parsed.success) throw new StaleScopeError();
  const scope = parsed.data;
  let snapshot: MemberBootstrap;
  try {
    // The camp check stays (a foreign-camp session never writes); the configured year is not needed.
    [snapshot] = await Promise.all([ctx.client.members.bootstrap(apiScope(scope)), readMemberCamp(ctx)]);
  } catch (error) {
    if (error instanceof ApiClientError && STALE_STATUSES.has(error.status)) throw new StaleScopeError();
    throw error;
  }
  if (snapshot.profile.id !== ctx.claims.profileId)
    throw new Error("Onboarding does not match your camp profile and year.");
  if (snapshot.year !== scope.year || snapshot.gates.year !== scope.year || (snapshot.eventId ?? undefined) !== scope.eventId)
    throw new StaleScopeError();
  return { snapshot, scope };
}

/**
 * Public actor-bound endpoints only; each server action creates this adapter after its guard.
 * `rendered` is the scope the page showed (see `renderedScopeSchema`): every write and read re-reads
 * that scope's snapshot and sends its event and year, so the gates a member completes are the ones
 * the page showed. A scope that no longer resolves is refused with a reload message.
 */
export function memberOnboardingActions(
  ctx: BrcMemberContext,
  audit: MemberRequestAudit | undefined,
  rendered: unknown,
): MemberOnboardingActions {
  // Re-read on every operation: the scope must still resolve at the moment of the write.
  const target = () => readRenderedOnboarding(ctx, rendered);
  const gateScope = async () => apiScope((await target()).scope);
  const result = async <T>(operation: () => Promise<T>): Promise<OnboardingActionResult<T>> => {
    try {
      return { success: true, data: await operation() };
    } catch (error) {
      if (error instanceof StaleScopeError) return { success: false, error: error.message };
      if (!(error instanceof z.ZodError))
        Sentry.captureException(error, { tags: { kind: "playaos", op: "member-onboarding" } });
      return {
        success: false,
        error:
          error instanceof z.ZodError
            ? error.issues.some((issue) => issue.path[0] === "rv_length_ft")
              ? "RV length must be a whole number between 10 and 50 feet."
              : "Check the entered details and try again."
            : "Could not complete this request. Reload and try again.",
      };
    }
  };
  const update = async (payload: Parameters<typeof ctx.client.members.updateOnboarding>[0]) => {
    const scope = await gateScope();
    const { year } = scope;
    const response = await ctx.client.members.updateOnboarding({ ...payload, ...scope });
    const yearly =
      payload.attendanceResponse !== undefined ||
      payload.shelterWizardDone !== undefined ||
      payload.transportMode !== undefined;
    if (
      response.profileId !== ctx.claims.profileId ||
      (yearly ? response.year !== year : response.year !== null && response.year !== year)
    )
      throw new Error("Onboarding response does not match your profile and year.");
  };
  return {
    acknowledgeAccount: () => result(() => update({ onboardingPasswordDone: true })),
    setAttendanceResponse: (value) =>
      result(() => update({ attendanceResponse: z.enum(["attending", "not_attending", "undecided"]).parse(value) })),
    updateRequiredFields: (input) =>
      result(async () => {
        const data = profile.parse(input);
        await update({
          firstName: data.first_name,
          lastName: data.last_name,
          phone: data.phone,
          emergencyContactName: data.emergency_contact_name,
          emergencyContactPhone: data.emergency_contact_phone,
          dietaryRestrictions: data.dietary_restrictions,
          // An absent key leaves the stored value unchanged; an empty answer clears it.
          tshirtSize: data.tshirt_size === undefined ? undefined : data.tshirt_size || null,
          transportMode: data.transport_mode,
        });
      }),
    signDocument: (documentId, signature, legalName, rendered) =>
      result(async () => {
        const data = z
          .object({
            documentId: id,
            signature: z.string().startsWith("data:image/png;base64,").max(2_000_000),
            legalName: text.min(1),
            eventId: id.nullable(),
          })
          .strict()
          .parse({ documentId, signature, legalName, eventId: rendered.eventId });
        // Re-read the scope the page rendered; a dialog for another event is stale.
        const { snapshot, scope } = await target();
        if (data.eventId !== (scope.eventId ?? null)) throw new StaleScopeError();
        if (!snapshot.unsignedDocuments.some((document) => document.id === data.documentId))
          throw new Error("This document is no longer pending for the configured camp year.");
        const receipt = await ctx.client.documents.sign(data.documentId, {
          // Sign for the event the member's rendered snapshot showed, so the signature completes that
          // event's gate even if a refresh moved the bootstrap meanwhile (a legacy event-less waiver
          // would otherwise get an annual signature the gate ignores). The API checks the event.
          ...(data.eventId ? { eventId: data.eventId } : {}),
          signature: { dataUrl: data.signature, type: "drawn", signerName: data.legalName },
          strict: true,
          ...(audit ? { audit } : {}),
        });
        return { signatureId: receipt.id };
      }),
    getSignedCopyUrl: (signatureId) => result(() => ctx.client.documents.signatureDownloadUrl(id.parse(signatureId))),
    getDocumentDownloadUrl: (filePath) =>
      result(() => ctx.client.documents.sourceDownloadUrl({ filePath: z.string().min(1).max(2048).parse(filePath) })),
    shelter: {
      markShelterWizardDone: () => result(() => update({ shelterWizardDone: true })),
      createShelterAndMarkWizardDone: (input) =>
        result(async () => {
          const data = tent.parse(input);
          const created = await ctx.client.shelters.createForMember({
            ...(await gateScope()),
            shelterType: data.shelter_type,
            name: data.name,
            maxOccupants: data.max_occupants,
            hasSpaceForOthers: data.hasSpaceForOthers,
            completeWizard: true,
          });
          return { shareUrl: created.shareUrl };
        }),
      createRvShelterAndMarkWizardDone: (input) =>
        result(async () => {
          const data = rv.parse(input);
          return ctx.client.shelters.createForMember({
            ...(await gateScope()),
            shelterType: "rv",
            name: data.name,
            maxOccupants: data.max_occupants,
            rvLengthFt: data.rv_length_ft,
            rvAmperage: data.rv_amperage,
            payerUserId: data.rv_dues_payer_user_id,
            mateUserIds: data.mate_user_ids,
            hasSpaceForOthers: data.hasSpaceForOthers,
            askingPrice: data.askingPrice,
            completeWizard: true,
          });
        }),
      searchMembers: async (query) => {
        const response = await ctx.client.shelters.searchMembers({ q: text.parse(query) });
        return response.data.map((member) => ({ id: member.id, name: member.name || "Member" }));
      },
      searchShelters: async (query) => {
        const q = text.parse(query).toLowerCase();
        const page = await ctx.client.shelters.memberPage(await gateScope());
        if (
          !Array.isArray(page.availableShelters) ||
          page.availableShelters.some((shelter) => !Array.isArray(shelter.members))
        )
          throw new Error("Shelter discovery is unavailable.");
        return page.availableShelters
          .filter((shelter) => (shelter.name ?? "").toLowerCase().includes(q))
          .map((shelter) => ({
            id: shelter.id,
            name: shelter.name || "Shelter",
            shelter_type: shelter.shelterType,
            owner_name: shelter.members.find((member) => member.isOwner)?.name ?? null,
            current_occupants: shelter.members.filter((member) => member.status === "confirmed").length,
          }));
      },
      requestJoinShelter: (shelterId) =>
        result(async () => {
          const shelterTarget = id.parse(shelterId);
          const scope = await gateScope();
          const page = await ctx.client.shelters.memberPage(scope);
          if (!page.availableShelters.some((shelter) => shelter.id === shelterTarget))
            throw new Error("This shelter is no longer available for this camp year.");
          await ctx.client.shelters.requestJoin(shelterTarget, scope);
        }),
      requestPayerShelter: (payerUserId) =>
        result(async () =>
          ctx.client.shelters.requestPayer({ payerUserId: id.parse(payerUserId), ...(await gateScope()) }),
        ),
      getPendingPayerRequests: async () =>
        (await ctx.client.shelters.pendingPayerRequests(await gateScope())).data.map(
          ({ assignmentId, userId, name }) => ({ assignmentId, userId, name }),
        ),
      resolvePendingPayerRequests: (shelterId, decisions) =>
        result(async () => {
          const payload = z
            .object({
              shelterId: id,
              decisions: z.array(z.object({ assignmentId: id, approved: z.boolean() }).strict()).max(100),
            })
            .strict()
            .parse({ shelterId, decisions });
          const scope = await gateScope();
          const [page, pending] = await Promise.all([
            ctx.client.shelters.memberPage(scope),
            ctx.client.shelters.pendingPayerRequests(scope),
          ]);
          const shelter = page.availableShelters.find((candidate) => candidate.id === payload.shelterId);
          if (!shelter || !shelter.members.some((member) => member.id === ctx.claims.profileId && member.isOwner))
            throw new Error("The payer shelter is no longer yours in this camp year.");
          const currentRequests = new Set(pending.data.map((request) => request.assignmentId));
          if (payload.decisions.some((decision) => !currentRequests.has(decision.assignmentId)))
            throw new Error("Payer requests have changed. Reload before deciding.");
          await ctx.client.shelters.resolvePayerRequests({ ...payload, ...scope });
        }),
    },
  };
}
