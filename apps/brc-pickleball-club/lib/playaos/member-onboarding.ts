import "server-only";
import * as Sentry from "@sentry/nextjs";
import type { MemberRequestAudit } from "./request-audit";
import { z } from "zod";
import type { MemberOnboardingActions } from "@playaos/ui-kit";
import type { OnboardingActionResult } from "@playaos/ui";
import { readMemberCampYear, type BrcMemberContext } from "./member-context";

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

export async function readMemberOnboarding(ctx: BrcMemberContext) {
  const year = await readMemberCampYear(ctx);
  const snapshot = await ctx.client.members.bootstrap();
  if (snapshot.year !== year || snapshot.gates.year !== year || snapshot.profile.id !== ctx.claims.profileId)
    throw new Error("Onboarding does not match your camp profile and year.");
  return snapshot;
}

/** Public actor-bound endpoints only; each server action creates this adapter after its guard. */
export function memberOnboardingActions(ctx: BrcMemberContext, audit?: MemberRequestAudit): MemberOnboardingActions {
  const result = async <T>(operation: () => Promise<T>): Promise<OnboardingActionResult<T>> => {
    try {
      return { success: true, data: await operation() };
    } catch (error) {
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
    const year = await readMemberCampYear(ctx);
    const response = await ctx.client.members.updateOnboarding({ ...payload, year });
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
    signDocument: (documentId, signature, legalName, scope) =>
      result(async () => {
        const data = z
          .object({
            documentId: id,
            signature: z.string().startsWith("data:image/png;base64,").max(2_000_000),
            legalName: text.min(1),
            eventId: id.nullable(),
          })
          .strict()
          .parse({ documentId, signature, legalName, eventId: scope.eventId });
        const snapshot = await readMemberOnboarding(ctx);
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
          const year = await readMemberCampYear(ctx);
          const created = await ctx.client.shelters.createForMember({
            year,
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
          const year = await readMemberCampYear(ctx);
          return ctx.client.shelters.createForMember({
            year,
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
        const year = await readMemberCampYear(ctx);
        const q = text.parse(query).toLowerCase();
        const page = await ctx.client.shelters.memberPage({ year });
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
          const target = id.parse(shelterId);
          const year = await readMemberCampYear(ctx);
          const page = await ctx.client.shelters.memberPage({ year });
          if (!page.availableShelters.some((shelter) => shelter.id === target))
            throw new Error("This shelter is no longer available for the configured camp year.");
          await ctx.client.shelters.requestJoin(target);
        }),
      requestPayerShelter: (payerUserId) =>
        result(async () =>
          ctx.client.shelters.requestPayer({ payerUserId: id.parse(payerUserId), year: await readMemberCampYear(ctx) }),
        ),
      getPendingPayerRequests: async () =>
        (await ctx.client.shelters.pendingPayerRequests({ year: await readMemberCampYear(ctx) })).data.map(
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
          const year = await readMemberCampYear(ctx);
          const [page, pending] = await Promise.all([
            ctx.client.shelters.memberPage({ year }),
            ctx.client.shelters.pendingPayerRequests({ year }),
          ]);
          const shelter = page.availableShelters.find((candidate) => candidate.id === payload.shelterId);
          if (!shelter || !shelter.members.some((member) => member.id === ctx.claims.profileId && member.isOwner))
            throw new Error("The payer shelter is no longer yours in the configured camp year.");
          const currentRequests = new Set(pending.data.map((request) => request.assignmentId));
          if (payload.decisions.some((decision) => !currentRequests.has(decision.assignmentId)))
            throw new Error("Payer requests have changed. Reload before deciding.");
          await ctx.client.shelters.resolvePayerRequests(payload);
        }),
    },
  };
}
