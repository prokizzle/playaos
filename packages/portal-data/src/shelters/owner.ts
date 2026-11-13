import { dbAdmin } from "@playa-os/db/client";
import { events, feeAssignments, feeTiers, profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray, isNotNull, isNull, type SQL, sql } from "drizzle-orm";

import {
  assertRvFieldsIfRequired,
  assertValidShelterData,
  assertValidShelterUpdate,
  isDimensionedType,
  isRvType,
  resolveRvAddonFeePayerUserId,
  type ShelterType,
} from "../contracts/shelters";
import { notifyAdminsOfMemberChange } from "../notifications/logistics";
import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";
import { selectFeeTierName } from "../services/fee-calculator-utils";
import { feeTierNotFoundMessage } from "../services/fee-scope";
import { isDraftEvent } from "./draft-visibility";
import { eligibleEventShelterProfileIds } from "./event-eligibility";
import { lockShelterProfiles, shelterRvPayer } from "./profile-lock";
import { createShelterShareListing } from "./share-listing";
import { logWizardDoneFailure, writeShelterWizardDone } from "./wizard-done";

export interface OwnerShelterPatch {
  name?: string | null;
  maxOccupants?: number;
  rvLengthFt?: number | null;
  rvAmperage?: number | null;
  shelterLengthFt?: number | null;
  shelterWidthFt?: number | null;
  shelterHeightFt?: number | null;
  needsPower?: boolean;
  needsPumping?: boolean;
  shelterDescription?: string | null;
}
export interface OwnerShelterCreate extends OwnerShelterPatch {
  shelterType: ShelterType;
  maxOccupants: number;
  year?: number;
  /** Create the shelter in this event (ADR-132); the caller resolves it first. */
  eventId?: string;
  payerUserId?: string | null;
  mateUserIds?: string[];
  completeWizard?: boolean;
  hasSpaceForOthers?: boolean;
  askingPrice?: number | null;
}
interface Actor {
  supabaseUserId?: string;
  orgId: string;
  userId: string;
}

/**
 * A by-id owner write's actor. `hideDrafts` is `!actorSeesDrafts(...)`: a caller who may not see
 * drafts gets a draft event's shelter as not found, before any 400 or 403 (ADR-128, playa-0i3qp.11.138).
 */
interface OwnerActor extends Actor {
  hideDrafts: boolean;
}
export class OwnerShelterError extends Error {
  constructor(
    readonly code: "validation" | "conflict" | "not_found" | "forbidden",
    message: string,
  ) {
    super(message);
  }
}
type Tx = Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0];

/** Where a shelter's RV addon fee lives: the shelter's event, or its annual year. */
export interface ShelterFeeScope {
  year: number | null;
  eventId: string | null;
}

function feeScope(scope: number | ShelterFeeScope): ShelterFeeScope {
  return typeof scope === "number" ? { year: scope, eventId: null } : scope;
}

/** The addon fee row(s) for `userId` in the scope. */
export function addonFeeWhere(orgId: string, userId: string, scope: number | ShelterFeeScope): SQL {
  const { year, eventId } = feeScope(scope);
  const inScope = eventId
    ? eq(feeAssignments.eventId, eventId)
    : and(isNull(feeAssignments.eventId), eq(feeAssignments.year, year as number));
  return and(
    eq(feeAssignments.orgId, orgId),
    eq(feeAssignments.userId, userId),
    eq(feeAssignments.feeType, "addon"),
    inScope,
  ) as SQL;
}

function validationData(data: OwnerShelterPatch) {
  return {
    name: data.name,
    max_occupants: data.maxOccupants,
    rv_length_ft: data.rvLengthFt,
    rv_amperage: data.rvAmperage,
    shelter_length_ft: data.shelterLengthFt,
    shelter_width_ft: data.shelterWidthFt,
    shelter_height_ft: data.shelterHeightFt,
    shelter_description: data.shelterDescription,
  };
}
function validate(operation: () => void) {
  try {
    operation();
  } catch (error) {
    throw new OwnerShelterError("validation", error instanceof Error ? error.message : "Invalid shelter");
  }
}
async function lockOwner(tx: Tx, actor: Actor) {
  const [owner] = await tx
    .select({ id: profiles.id, name: profiles.name })
    .from(profiles)
    .where(and(eq(profiles.id, actor.userId), eq(profiles.orgId, actor.orgId)))
    // NO KEY UPDATE, as in profile-lock.ts: it serializes with registration and the other shelter
    // writers, and does not block a fee or assignment insert's foreign-key FOR KEY SHARE.
    .for("no key update")
    .limit(1);
  if (!owner) throw new OwnerShelterError("not_found", "Member not found");
  return owner;
}
/**
 * Lock the actor's shelter. With `eventId` it must be that event's shelter (else not found);
 * without it an event shelter is refused, as before event scope existed.
 */
async function ownShelter(tx: Tx, actor: OwnerActor, id: string, eventId?: string) {
  const [shelter] = await tx
    .select()
    .from(shelters)
    // An event-scoped call never locks another event's or an annual row. The annual path still
    // reads an event row so it can refuse it with a validation error rather than not found.
    .where(
      and(eq(shelters.id, id), eq(shelters.orgId, actor.orgId), eventId ? eq(shelters.eventId, eventId) : undefined),
    )
    .for("update")
    .limit(1);
  if (!shelter || (actor.hideDrafts && (await isDraftEvent(tx, actor.orgId, shelter.eventId))))
    throw new OwnerShelterError("not_found", "Shelter not found");
  if (!eventId && (shelter.eventId !== null || shelter.year === null))
    throw new OwnerShelterError("validation", "Event-scoped shelters require event-specific operations");
  if (shelter.ownerUserId !== actor.userId)
    throw new OwnerShelterError("forbidden", "You can only change your own shelter");
  // ADR-132: an archived event's shelters are read-only. The event stays FOR SHARE until commit,
  // after the shelter lock, so an archive cannot land between this check and the write.
  await assertEventWritable(tx, actor.orgId, shelter.eventId);
  return shelter;
}

/** A missing RV tier aborts the write; the message names the tier and the event or year to add it to. */
async function missingAddonTier(tx: Tx, orgId: string, tierName: string, scope: ShelterFeeScope): Promise<never> {
  const event = scope.eventId
    ? await tx.query.events.findFirst({
        where: and(eq(events.id, scope.eventId), eq(events.orgId, orgId)),
        columns: { name: true },
      })
    : undefined;
  throw new OwnerShelterError("validation", feeTierNotFoundMessage({ tierName, scope, eventName: event?.name }));
}

/**
 * Keep fee assignment atomic with the shelter and key it to the shelter's year, or for an event
 * shelter to that event's fee tier and assignment.
 */
export async function assignShelterAddon(
  tx: Tx,
  actor: Actor,
  type: ShelterType,
  amperage: number,
  scope: number | ShelterFeeScope,
) {
  const { year, eventId } = feeScope(scope);
  const tierName = selectFeeTierName(type, amperage);
  if (eventId) {
    const tier = await tx.query.feeTiers.findFirst({
      where: and(
        eq(feeTiers.orgId, actor.orgId),
        eq(feeTiers.eventId, eventId),
        eq(feeTiers.isActive, true),
        eq(feeTiers.name, tierName),
      ),
      columns: { id: true },
    });
    if (!tier) return missingAddonTier(tx, actor.orgId, tierName, { year, eventId });
    await tx
      .insert(feeAssignments)
      .values({ orgId: actor.orgId, userId: actor.userId, eventId, year: null, feeTierId: tier.id, feeType: "addon" })
      .onConflictDoUpdate({
        target: [feeAssignments.orgId, feeAssignments.eventId, feeAssignments.userId, feeAssignments.feeType],
        targetWhere: isNotNull(feeAssignments.eventId),
        set: { feeTierId: tier.id, assignedAt: new Date().toISOString() },
        setWhere: eq(feeAssignments.orgId, actor.orgId),
      });
    return;
  }
  if (year === null) throw new OwnerShelterError("validation", "Legacy shelter is missing its year");
  const tier = await tx.query.feeTiers.findFirst({
    where: and(
      eq(feeTiers.orgId, actor.orgId),
      // An event tier can carry a backfilled year; the annual path must never bill it.
      isNull(feeTiers.eventId),
      eq(feeTiers.year, year),
      eq(feeTiers.isActive, true),
      eq(feeTiers.name, tierName),
    ),
    columns: { id: true },
  });
  if (!tier) return missingAddonTier(tx, actor.orgId, tierName, { year, eventId: null });
  await tx
    .insert(feeAssignments)
    .values({ orgId: actor.orgId, userId: actor.userId, year, feeTierId: tier.id, feeType: "addon" })
    .onConflictDoUpdate({
      target: [feeAssignments.orgId, feeAssignments.userId, feeAssignments.year, feeAssignments.feeType],
      targetWhere: isNull(feeAssignments.eventId),
      set: { feeTierId: tier.id, assignedAt: new Date().toISOString() },
      setWhere: eq(feeAssignments.orgId, actor.orgId),
    });
}

/**
 * With `data.eventId` the shelter, its assignments and the RV addon fee belong to that event; the
 * owner and every invitee must be confirmed, attending participants of the published event, and
 * the wizard flag is the event's. Otherwise the annual path for `data.year`, which is then required.
 */
export async function createOwnedShelter(actor: Actor, data: OwnerShelterCreate) {
  const eventId = data.eventId;
  // The caller resolves the scope (ADR-132); an annual create never falls back to the clock.
  const year = eventId ? null : (data.year ?? null);
  if (!eventId && year === null) throw new OwnerShelterError("validation", "Specify eventId or year");
  const scope: ShelterFeeScope = { year, eventId: eventId ?? null };
  validate(() => {
    if (data.completeWizard) {
      // Wizard intentionally collects dimensions later; supplied fields still validate.
      assertValidShelterUpdate(data.shelterType, validationData(data));
      assertRvFieldsIfRequired(data.shelterType, data.rvLengthFt ?? null, data.rvAmperage ?? null);
    } else {
      assertValidShelterData({
        ...validationData(data),
        shelter_type: data.shelterType,
        max_occupants: data.maxOccupants,
      });
    }
  });
  const result = await dbAdmin.transaction(async (tx) => {
    // Lock order (context/knowledge/patterns/event-row-lock-order.md): the org, then every profile
    // the inserts reference (owner, mates, payer) in id order, then the event. The shelter,
    // assignment and fee inserts take these through their foreign keys. Reached late, an admin
    // member edit holding the org FOR UPDATE, or an invitee's registration holding their profile
    // and waiting for the event, could deadlock with this create (40P01).
    await lockOrgKeyShare(tx, actor.orgId);
    const inviteIds = [
      ...new Set([...(data.mateUserIds ?? []), ...(data.payerUserId ? [data.payerUserId] : [])]),
    ].filter((id) => id !== actor.userId);
    // A legacy wizard create writes the owner's participation in this transaction, and that writer
    // locks the owner FOR UPDATE. Take that mode now, in id order, so it is not an upgrade later.
    const writesWizardInTx = data.completeWizard && year !== null;
    await lockShelterProfiles(tx, actor.orgId, [actor.userId, ...inviteIds], {
      forUpdate: writesWizardInTx ? [actor.userId] : [],
    });
    const owner = await lockOwner(tx, actor);
    // ADR-132 and the lock order (context/knowledge/patterns/event-row-lock-order.md): the event
    // FOR SHARE comes before the eligibility query. That query locks the invitees' participations,
    // and a registration holds the event FOR UPDATE before their participation, so taking the
    // participations first could deadlock against it.
    if (eventId) await assertEventWritable(tx, actor.orgId, eventId);
    // One query (and one FOR SHARE lock pass) for the owner and every invitee.
    const eligibleIds = eventId
      ? await eligibleEventShelterProfileIds(tx, {
          orgId: actor.orgId,
          eventId,
          profileIds: [actor.userId, ...inviteIds],
        })
      : undefined;
    const eligible = (profileId: string) => !eligibleIds || eligibleIds.has(profileId);
    if (!eligible(actor.userId))
      throw new OwnerShelterError("forbidden", "Shelters require confirmed participation in a published event");
    const existing = await tx.query.shelters.findFirst({
      where: and(
        eventId ? eq(shelters.eventId, eventId) : and(isNull(shelters.eventId), eq(shelters.year, year as number)),
        eq(shelters.orgId, actor.orgId),
        eq(shelters.ownerUserId, actor.userId),
      ),
      columns: { id: true },
    });
    if (existing)
      throw new OwnerShelterError(
        "conflict",
        eventId
          ? "You already have a shelter registered for this event"
          : "You already have a shelter registered for this year",
      );
    if (inviteIds.length + 1 > data.maxOccupants)
      throw new OwnerShelterError("validation", "Invitations exceed shelter capacity");
    if (inviteIds.length) {
      const invitees = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.orgId, actor.orgId), inArray(profiles.id, inviteIds)));
      if (invitees.length !== inviteIds.length) throw new OwnerShelterError("not_found", "Invited member not found");
      if (!inviteIds.every(eligible))
        throw new OwnerShelterError("validation", "Every invited member must be attending this event");
    }
    const [shelter] = await tx
      .insert(shelters)
      .values({
        orgId: actor.orgId,
        ownerUserId: actor.userId,
        year,
        eventId: eventId ?? null,
        name: data.name?.trim() || null,
        shelterType: data.shelterType,
        maxOccupants: data.maxOccupants,
        rvLengthFt: data.rvLengthFt,
        rvAmperage: data.rvAmperage,
        shelterLengthFt: data.shelterLengthFt == null ? null : String(data.shelterLengthFt),
        shelterWidthFt: data.shelterWidthFt == null ? null : String(data.shelterWidthFt),
        shelterHeightFt: data.shelterHeightFt == null ? null : String(data.shelterHeightFt),
        needsPower: data.needsPower,
        needsPumping: data.needsPumping,
        shelterDescription: data.shelterDescription,
        rvDuesPayerUserId: data.payerUserId && data.payerUserId !== actor.userId ? data.payerUserId : null,
      })
      .returning({ id: shelters.id });
    if (!shelter) throw new Error("Shelter insert returned no row");
    await tx.insert(shelterAssignments).values([
      {
        orgId: actor.orgId,
        shelterId: shelter.id,
        eventId: eventId ?? null,
        userId: actor.userId,
        isOwner: true,
        status: "confirmed",
      },
      ...inviteIds.map((userId) => ({
        orgId: actor.orgId,
        shelterId: shelter.id,
        eventId: eventId ?? null,
        userId,
        isOwner: false,
        status: "invited",
        invitedBy: actor.userId,
      })),
    ]);
    if (writesWizardInTx && year !== null) {
      // Legacy shelter: atomic with the create, as before. The owner is already held FOR UPDATE
      // above, so the writer's own profile lock takes nothing new (playa-0i3qp.11.5.5).
      await writeShelterWizardDone(
        tx,
        { orgId: actor.orgId, profileId: actor.userId, scope: { year } },
        "createOwnedShelter.wizardDone",
        {},
      );
    } else if (!data.completeWizard && isRvType(data.shelterType) && data.rvAmperage) {
      await assignShelterAddon(
        tx,
        { ...actor, userId: data.payerUserId ?? actor.userId },
        data.shelterType,
        data.rvAmperage,
        scope,
      );
    }
    return { shelterId: shelter.id, name: owner.name };
  });
  // The event wizard flag lives on the participation; the shelter is committed either way.
  // After commit, in its own transaction: inside the create it would take the event participation
  // after the shelter inserts, out of the lock order.
  if (data.completeWizard && eventId) {
    const extra = { shelterId: result.shelterId };
    await dbAdmin
      .transaction((tx) =>
        writeShelterWizardDone(
          tx,
          { orgId: actor.orgId, profileId: actor.userId, scope: { eventId } },
          "createOwnedShelter.wizardDone",
          extra,
        ),
      )
      .catch(logWizardDoneFailure("createOwnedShelter.wizardDone", extra));
  }
  notifyAdminsOfMemberChange({
    orgId: actor.orgId,
    memberId: actor.userId,
    memberName: result.name ?? "A member",
    changeType: "Shelter",
    changeDetails: [`Registered a new ${data.shelterType} shelter: "${data.name ?? "Unnamed"}"`],
  });
  let shareUrl: string | null = null;
  if (data.hasSpaceForOthers && actor.supabaseUserId) {
    try {
      shareUrl = await createShelterShareListing({
        supabaseUserId: actor.supabaseUserId,
        shelterType: data.shelterType,
        name: data.name ?? "Shelter",
        maxOccupants: data.maxOccupants,
        askingPrice: data.askingPrice,
      });
    } catch (error) {
      logError(error, { action: "createOwnedShelter.shareListing", extra: { shelterId: result.shelterId } });
    }
  }
  return { shelterId: result.shelterId, shareUrl };
}

/** With `eventId` only that event's shelter matches; its RV addon fee is the event's. */
export async function updateOwnedShelter(actor: OwnerActor, id: string, data: OwnerShelterPatch, eventId?: string) {
  const result = await dbAdmin.transaction(async (tx) => {
    // Lock order (event-row-lock-order.md): the org, then the owner and a separate RV payer in id
    // order, before the shelter and the event. The add-on fee upsert takes the payer through its
    // foreign key; reached late, the payer's registration holding their profile and waiting for the
    // event could deadlock. The payer is only known from the shelter row, so read it unlocked here
    // and re-check it once the shelter is locked.
    await lockOrgKeyShare(tx, actor.orgId);
    const payerBefore = await shelterRvPayer(tx, actor.orgId, id);
    await lockShelterProfiles(tx, actor.orgId, payerBefore ? [actor.userId, payerBefore] : [actor.userId]);
    const owner = await lockOwner(tx, actor);
    const shelter = await ownShelter(tx, actor, id, eventId);
    if ((shelter.rvDuesPayerUserId ?? null) !== payerBefore)
      throw new OwnerShelterError("conflict", "This shelter changed while it was being saved. Try again.");
    const scope: ShelterFeeScope = { year: shelter.year, eventId: shelter.eventId };
    const type = shelter.shelterType as ShelterType;
    const validated = validationData(data);
    if (isDimensionedType(type)) {
      const dimensions = [
        ["shelterLengthFt", "shelter_length_ft"],
        ["shelterWidthFt", "shelter_width_ft"],
        ["shelterHeightFt", "shelter_height_ft"],
      ] as const;
      const changed = dimensions.some(
        ([key]) => data[key] !== undefined && data[key] !== (shelter[key] === null ? null : Number(shelter[key])),
      );
      for (const [key, contractKey] of dimensions) {
        if (changed)
          validated[contractKey] =
            data[key] !== undefined ? data[key] : shelter[key] === null ? null : Number(shelter[key]);
        else delete validated[contractKey];
      }
    }
    if (type === "other" && data.shelterDescription === shelter.shelterDescription)
      delete validated.shelter_description;
    validate(() => assertValidShelterUpdate(type, validated));
    const update: Partial<typeof shelters.$inferInsert> = {};
    if (data.name !== undefined) update.name = data.name?.trim() || null;
    if (data.maxOccupants !== undefined) {
      const [occupied] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(shelterAssignments)
        .where(
          and(
            eq(shelterAssignments.orgId, actor.orgId),
            eq(shelterAssignments.shelterId, id),
            inArray(shelterAssignments.status, ["pending", "confirmed", "invited"]),
          ),
        );
      if ((occupied?.count ?? 0) > data.maxOccupants)
        throw new OwnerShelterError("conflict", "Capacity cannot be below current occupants and invitations");
      update.maxOccupants = data.maxOccupants;
    }
    if (isRvType(type)) {
      if (data.rvLengthFt !== undefined) update.rvLengthFt = data.rvLengthFt;
      if (data.rvAmperage !== undefined) update.rvAmperage = data.rvAmperage;
      if (data.rvAmperage !== undefined && data.rvAmperage !== shelter.rvAmperage) {
        const payer = resolveRvAddonFeePayerUserId(shelter.ownerUserId, shelter.rvDuesPayerUserId);
        if (payer && data.rvAmperage)
          await assignShelterAddon(tx, { ...actor, userId: payer }, type, data.rvAmperage, scope);
        else if (payer) await tx.delete(feeAssignments).where(addonFeeWhere(actor.orgId, payer, scope));
      }
    }
    if (isDimensionedType(type)) {
      if (data.shelterLengthFt !== undefined)
        update.shelterLengthFt = data.shelterLengthFt === null ? null : String(data.shelterLengthFt);
      if (data.shelterWidthFt !== undefined)
        update.shelterWidthFt = data.shelterWidthFt === null ? null : String(data.shelterWidthFt);
      if (data.shelterHeightFt !== undefined)
        update.shelterHeightFt = data.shelterHeightFt === null ? null : String(data.shelterHeightFt);
    }
    if (["car", "truck", "van"].includes(type)) {
      if (data.needsPower !== undefined) update.needsPower = data.needsPower;
      if (data.needsPumping !== undefined) update.needsPumping = data.needsPumping;
    }
    if (type === "other" && data.shelterDescription !== undefined) update.shelterDescription = data.shelterDescription;
    if (!Object.keys(update).length) throw new OwnerShelterError("validation", "No fields to update");
    await tx
      .update(shelters)
      .set(update)
      .where(and(eq(shelters.id, id), eq(shelters.orgId, actor.orgId)));
    return {
      name: owner.name,
      type,
      feesRecalculated: isRvType(type) && data.rvAmperage !== undefined && data.rvAmperage !== shelter.rvAmperage,
    };
  });
  notifyAdminsOfMemberChange({
    orgId: actor.orgId,
    memberId: actor.userId,
    memberName: result.name ?? "A member",
    changeType: "Shelter",
    changeDetails: [`Updated their ${result.type} shelter`],
  });
  return { updated: true as const, feesRecalculated: result.feesRecalculated };
}

/** With `eventId` only that event's shelter matches; its RV addon fee is the event's. */
export async function deleteOwnedShelter(actor: OwnerActor, id: string, eventId?: string) {
  const result = await dbAdmin.transaction(async (tx) => {
    const owner = await lockOwner(tx, actor);
    const shelter = await ownShelter(tx, actor, id, eventId);
    if (isRvType(shelter.shelterType as ShelterType))
      await tx
        .delete(feeAssignments)
        .where(
          addonFeeWhere(
            actor.orgId,
            resolveRvAddonFeePayerUserId(shelter.ownerUserId, shelter.rvDuesPayerUserId) ?? actor.userId,
            { year: shelter.year, eventId: shelter.eventId },
          ),
        );
    await tx.delete(shelters).where(and(eq(shelters.id, id), eq(shelters.orgId, actor.orgId)));
    return { name: owner.name, shelterType: shelter.shelterType };
  });
  notifyAdminsOfMemberChange({
    orgId: actor.orgId,
    memberId: actor.userId,
    memberName: result.name ?? "A member",
    changeType: "Shelter",
    changeDetails: [`Deleted their ${result.shelterType} shelter`],
  });
  return { shelterType: result.shelterType };
}
