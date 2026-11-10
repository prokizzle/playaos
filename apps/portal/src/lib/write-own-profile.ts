import "server-only";

import type { profiles } from "@playa-os/db/schema";
import { type OwnProfileWriteResult, writeOwnProfile } from "@playa-os/portal-data/participation/own-profile-write";
import type { ParticipationPatch } from "@playa-os/portal-data/participation/write";

import { participationScopeOf } from "./participation-scope";
import type { RenderableEventScope } from "./request-event-scope";

/**
 * A member's own profile save for the scope the page rendered (ADR-132). The caller has already
 * re-authorized the scope token. The shared writer (`writeOwnProfile` in portal-data, also used by
 * `PATCH /api/v1/members/me/profile`) owns the transaction and its lock order.
 */
export function writeOwnProfileForScope(
  actor: { orgId: string; profileId: string },
  scope: RenderableEventScope,
  profileUpdate: Partial<typeof profiles.$inferInsert>,
  patch: ParticipationPatch,
): Promise<OwnProfileWriteResult> {
  return writeOwnProfile(actor, participationScopeOf(scope), profileUpdate, patch);
}
