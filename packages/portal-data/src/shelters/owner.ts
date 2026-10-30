import { dbAdmin } from "@playa-os/db/client";
import { feeAssignments, feeTiers, memberCampYears, profiles, shelterAssignments, shelters } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";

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
import { getActiveCampYear } from "../queries/active-year";
import { selectFeeTierName } from "../services/fee-calculator-utils";
import { createShelterShareListing } from "./share-listing";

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
export class OwnerShelterError extends Error {
  constructor(
    readonly code: "validation" | "conflict" | "not_found" | "forbidden",
    message: string,
  ) {
    super(message);
  }
}
type Tx = Parameters<Parameters<typeof dbAdmin.transaction>[0]>[0];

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
    .for("update")
    .limit(1);
  if (!owner) throw new OwnerShelterError("not_found", "Member not found");
  return owner;
}
async function ownShelter(tx: Tx, actor: Actor, id: string) {
  const [shelter] = await tx
    .select()
    .from(shelters)
    .where(and(eq(shelters.id, id), eq(shelters.orgId, actor.orgId)))
    .for("update")
    .limit(1);
  if (!shelter) throw new OwnerShelterError("not_found", "Shelter not found");
  if (shelter.eventId !== null || shelter.year === null)
    throw new OwnerShelterError("validation", "Event-scoped shelters require event-specific operations");
  if (shelter.ownerUserId !== actor.userId)
    throw new OwnerShelterError("forbidden", "You can only change your own shelter");
  return shelter;
}

/** Keep fee assignment atomic with the shelter and key it to the shelter's year. */
export async function assignShelterAddon(tx: Tx, actor: Actor, type: ShelterType, amperage: number, year: number) {
  const tier = await tx.query.feeTiers.findFirst({
    where: and(
      eq(feeTiers.orgId, actor.orgId),
      eq(feeTiers.year, year),
      eq(feeTiers.isActive, true),
      eq(feeTiers.name, selectFeeTierName(type, amperage)),
    ),
    columns: { id: true },
  });
  if (!tier) throw new OwnerShelterError("validation", `RV fee tier not configured for ${year}`);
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

export async function createOwnedShelter(actor: Actor, data: OwnerShelterCreate) {
  const year = data.year ?? (await getActiveCampYear(actor.orgId));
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
    const owner = await lockOwner(tx, actor);
    const existing = await tx.query.shelters.findFirst({
      where: and(
        isNull(shelters.eventId),
        eq(shelters.orgId, actor.orgId),
        eq(shelters.ownerUserId, actor.userId),
        eq(shelters.year, year),
      ),
      columns: { id: true },
    });
    if (existing) throw new OwnerShelterError("conflict", "You already have a shelter registered for this year");
    const inviteIds = [
      ...new Set([...(data.mateUserIds ?? []), ...(data.payerUserId ? [data.payerUserId] : [])]),
    ].filter((id) => id !== actor.userId);
    if (inviteIds.length + 1 > data.maxOccupants)
      throw new OwnerShelterError("validation", "Invitations exceed shelter capacity");
    if (inviteIds.length) {
      const invitees = await tx
        .select({ id: profiles.id })
        .from(profiles)
        .where(and(eq(profiles.orgId, actor.orgId), inArray(profiles.id, inviteIds)));
      if (invitees.length !== inviteIds.length) throw new OwnerShelterError("not_found", "Invited member not found");
    }
    const [shelter] = await tx
      .insert(shelters)
      .values({
        orgId: actor.orgId,
        ownerUserId: actor.userId,
        year,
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
      { orgId: actor.orgId, shelterId: shelter.id, userId: actor.userId, isOwner: true, status: "confirmed" },
      ...inviteIds.map((userId) => ({
        orgId: actor.orgId,
        shelterId: shelter.id,
        userId,
        isOwner: false,
        status: "invited",
        invitedBy: actor.userId,
      })),
    ]);
    if (data.completeWizard) {
      await tx
        .insert(memberCampYears)
        .values({ orgId: actor.orgId, userId: actor.userId, year, shelterWizardDone: true })
        .onConflictDoUpdate({
          target: [memberCampYears.userId, memberCampYears.year, memberCampYears.orgId],
          set: { shelterWizardDone: true },
        });
    } else if (isRvType(data.shelterType) && data.rvAmperage) {
      await assignShelterAddon(
        tx,
        { ...actor, userId: data.payerUserId ?? actor.userId },
        data.shelterType,
        data.rvAmperage,
        year,
      );
    }
    return { shelterId: shelter.id, name: owner.name };
  });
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

export async function updateOwnedShelter(actor: Actor, id: string, data: OwnerShelterPatch) {
  const result = await dbAdmin.transaction(async (tx) => {
    const owner = await lockOwner(tx, actor);
    const shelter = await ownShelter(tx, actor, id);
    if (shelter.year === null)
      throw new OwnerShelterError("validation", "Event-scoped shelters require event-specific operations");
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
          await assignShelterAddon(tx, { ...actor, userId: payer }, type, data.rvAmperage, shelter.year);
        else if (payer)
          await tx
            .delete(feeAssignments)
            .where(
              and(
                eq(feeAssignments.orgId, actor.orgId),
                eq(feeAssignments.userId, payer),
                eq(feeAssignments.year, shelter.year),
                eq(feeAssignments.feeType, "addon"),
              ),
            );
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

export async function deleteOwnedShelter(actor: Actor, id: string) {
  const result = await dbAdmin.transaction(async (tx) => {
    const owner = await lockOwner(tx, actor);
    const shelter = await ownShelter(tx, actor, id);
    if (shelter.year === null)
      throw new OwnerShelterError("validation", "Event-scoped shelters require event-specific operations");
    if (isRvType(shelter.shelterType as ShelterType))
      await tx
        .delete(feeAssignments)
        .where(
          and(
            eq(feeAssignments.orgId, actor.orgId),
            eq(
              feeAssignments.userId,
              resolveRvAddonFeePayerUserId(shelter.ownerUserId, shelter.rvDuesPayerUserId) ?? actor.userId,
            ),
            eq(feeAssignments.feeType, "addon"),
            eq(feeAssignments.year, shelter.year),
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
