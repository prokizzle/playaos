import "server-only";

import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import type { EventAccessActor } from "@playa-os/portal-auth";
import { type ParticipationPatch, writeParticipation } from "@playa-os/portal-data/participation/write";
import { NotFoundError } from "@playa-os/portal-infra/errors/errors";

import { participationScopeOf } from "./participation-scope";
import { type RenderableEventScope, resolveRenderedEventScope } from "./request-event-scope";

/**
 * Write an admin edit to a member's participation for the scope the page rendered (ADR-132).
 *
 * The token is re-authorized, never re-read from the event cookie: another tab may have switched
 * events since render. An event writes that event's participation only and never creates one (a
 * member without one is NotFoundError); the annual path writes the rendered year's row.
 */
export async function writeRenderedScopeFields(
  actor: EventAccessActor,
  scopeToken: unknown,
  memberId: string,
  patch: ParticipationPatch,
): Promise<void> {
  const scope = await resolveRenderedEventScope(actor, scopeToken, "manage");
  await writeScopeFields(actor.orgId, scope, memberId, patch);
}

/**
 * Write an admin edit to a member's participation in a scope the caller already resolved for this
 * request. Same rules as `writeRenderedScopeFields`: an event never gets a participation created
 * (NotFoundError), the annual path writes the scope's year.
 */
export async function writeScopeFields(
  orgId: string,
  scope: RenderableEventScope,
  memberId: string,
  patch: ParticipationPatch,
): Promise<void> {
  const target = { orgId, profileId: memberId, scope: participationScopeOf(scope) };
  const result = await dbAdmin.transaction((tx) =>
    writeParticipation(tx as unknown as Tx, target, patch, { create: false }),
  );
  if (scope.kind === "event" && result.event.status !== "written") {
    throw new NotFoundError("Event participation", memberId);
  }
}
