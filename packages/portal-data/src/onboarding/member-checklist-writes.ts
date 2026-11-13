/**
 * A member's own onboarding checklist writes on `/api/v1/onboarding` (ADR-132, playa-0i3qp.11.3.6).
 *
 * Each runs in one transaction that refuses an archived event (`EventReadOnlyError`) and holds the
 * event FOR SHARE until commit, so an archive waits for the write. Lock order follows the lattice
 * (context/knowledge/patterns/event-row-lock-order.md): org KEY SHARE, then the member's profile
 * KEY SHARE, then the row being changed, then the event, and the participation check only after the
 * event lock, never before it.
 *
 * The profile lock comes before the event because a first insert takes the profile FOR KEY SHARE
 * through its foreign key anyway. Taken late, while holding the event FOR SHARE, it waits on a
 * registration that holds the profile FOR UPDATE and wants the event next: a deadlock (40P01).
 * KEY SHARE is the mode the foreign key takes, so nothing here upgrades it later.
 *
 * Drafts are admin-only (ADR-128, playa-0i3qp.11.127). The caller states whether the actor sees
 * drafts; for one who does not, a draft event reads as unknown (`NotFoundError`), for a new row and
 * for an existing row attached to one alike.
 */
import type { Tx } from "@playa-os/db";
import {
  createMemberCustomChecklistItem,
  deleteMemberCustomChecklistItem,
  updateMemberCustomChecklistItem,
  upsertOnboardingProgress,
} from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { eventParticipations, memberCustomChecklistItems, profiles } from "@playa-os/db/schema";
import { NotFoundError } from "@playa-os/portal-infra/errors";
import { and, eq } from "drizzle-orm";

import { assertEventWritable } from "../org/event-writable";
import { lockOrgKeyShare } from "../participation/org-lock";

export type ChecklistWriteScope = { eventId: string } | { year: number };

interface Actor {
  orgId: string;
  profileId: string;
  /** True only for an active admin. Required, so every adapter decides rather than defaults. */
  seesDrafts: boolean;
}

/** Mark a checklist item done or not done for one event or year. No existing row is locked first. */
export async function setOwnOnboardingProgress(
  actor: Actor,
  input: { itemId: string; completed: boolean; scope: ChecklistWriteScope },
) {
  return inTransaction(async (tx) => {
    // org KEY SHARE, profile KEY SHARE, event FOR SHARE, the participation check, then the write.
    await lockOrgAndProfile(tx, actor);
    await lockScopeEvent(tx, actor, input.scope);
    return upsertOnboardingProgress(
      { orgId: actor.orgId, userId: actor.profileId, itemId: input.itemId, completed: input.completed, ...input.scope },
      tx,
    );
  });
}

/** Create a personal checklist item for one event or year. */
export async function createOwnCustomChecklistItem(
  actor: Actor,
  input: { categoryId: string; name: string; scope: ChecklistWriteScope },
) {
  return inTransaction(async (tx) => {
    // org KEY SHARE, profile KEY SHARE, event FOR SHARE, the participation check, then the insert.
    await lockOrgAndProfile(tx, actor);
    await lockScopeEvent(tx, actor, input.scope);
    return createMemberCustomChecklistItem(
      { orgId: actor.orgId, userId: actor.profileId, categoryId: input.categoryId, name: input.name, ...input.scope },
      tx,
    );
  });
}

/** Set completion of the member's own custom item, in the item's event or year. Null when not theirs. */
export async function updateOwnCustomChecklistItem(actor: Actor, input: { itemId: string; completed: boolean }) {
  return inTransaction(async (tx) => {
    // org KEY SHARE, profile KEY SHARE, the item FOR UPDATE, its event FOR SHARE, the participation check.
    await lockOrgAndProfile(tx, actor);
    if (!(await lockOwnItemScope(tx, actor, input.itemId))) return null;
    return updateMemberCustomChecklistItem(
      { orgId: actor.orgId, userId: actor.profileId, itemId: input.itemId, completed: input.completed },
      tx,
    );
  });
}

/** Delete the member's own custom item. Null when not theirs. */
export async function deleteOwnCustomChecklistItem(actor: Actor, input: { itemId: string }) {
  return inTransaction(async (tx) => {
    // org KEY SHARE, profile KEY SHARE, the item FOR UPDATE, its event FOR SHARE, the participation check.
    await lockOrgAndProfile(tx, actor);
    if (!(await lockOwnItemScope(tx, actor, input.itemId))) return null;
    return deleteMemberCustomChecklistItem({ orgId: actor.orgId, userId: actor.profileId, itemId: input.itemId }, tx);
  });
}

/**
 * org KEY SHARE, then the acting member's profile row (tenant-scoped) FOR KEY SHARE. An unknown or
 * foreign profile is NotFoundError, before any other row is locked.
 */
async function lockOrgAndProfile(tx: Tx, actor: Actor): Promise<void> {
  await lockOrgKeyShare(tx, actor.orgId);
  const [profile] = await tx
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.orgId, actor.orgId), eq(profiles.id, actor.profileId)))
    .for("key share");
  if (!profile) throw new NotFoundError("Profile");
}

function inTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return dbAdmin.transaction(async (rawTx) => fn(rawTx as unknown as Tx));
}

/**
 * Lock the member's own item FOR UPDATE and check its event, read from the locked row. False when
 * the item is not the member's in this org.
 *
 * The caller named only the item, so a not-found on the stored event (a draft the actor may not
 * see, ADR-128) or on the member's participation in it is also false: the item then reads exactly
 * like an unknown one, and no error carries the stored event's id (#2517 review round 2). An
 * archived event stays `EventReadOnlyError`, since a visible event's read-only state is public.
 */
async function lockOwnItemScope(tx: Tx, actor: Actor, itemId: string): Promise<boolean> {
  const [item] = await tx
    .select({ eventId: memberCustomChecklistItems.eventId })
    .from(memberCustomChecklistItems)
    .where(
      and(
        eq(memberCustomChecklistItems.id, itemId),
        eq(memberCustomChecklistItems.orgId, actor.orgId),
        eq(memberCustomChecklistItems.userId, actor.profileId),
      ),
    )
    .for("update");
  if (!item) return false;
  try {
    await lockScopeEvent(tx, actor, item.eventId ? { eventId: item.eventId } : null);
  } catch (error) {
    if (error instanceof NotFoundError) return false;
    throw error;
  }
  return true;
}

/**
 * Hold the scope's event FOR SHARE (archived: `EventReadOnlyError`; unknown, foreign, or a draft
 * the actor may not see: `NotFoundError`), then require the member's participation in it. The annual path takes no lock.
 */
async function lockScopeEvent(tx: Tx, actor: Actor, scope: ChecklistWriteScope | null): Promise<void> {
  if (!scope || !("eventId" in scope)) return;
  await assertEventWritable(tx, actor.orgId, scope.eventId, { hideDrafts: !actor.seesDrafts });
  const [participation] = await tx
    .select({ id: eventParticipations.id })
    .from(eventParticipations)
    .where(
      and(
        eq(eventParticipations.orgId, actor.orgId),
        eq(eventParticipations.eventId, scope.eventId),
        eq(eventParticipations.profileId, actor.profileId),
      ),
    )
    .limit(1);
  if (!participation) throw new NotFoundError("Event participation");
}
