import { ForbiddenError } from "@playa-os/portal-infra/errors/errors";
import { isAdminRole } from "@playa-os/shared";

export type EventAccessActor = { orgId: string; profileId: string; role: string | null };
export type EventAccessOperation =
  | "read_description"
  | "read_member_event"
  | "manage"
  | "read_roster"
  | "read_own"
  | "mutate_own"
  | "mutate_confirmed_own";
export type EventAccessRecord = {
  orgId: string;
  status: "draft" | "published" | "archived";
};
export type EventParticipationRecord = { profileId: string; status?: string } | null;

/** Apply the initial event visibility/lifecycle matrix after loading records with org/event scope. */
export function assertEventAccess(
  actor: EventAccessActor,
  event: EventAccessRecord,
  participation: EventParticipationRecord,
  operation: EventAccessOperation,
): void {
  if (event.orgId !== actor.orgId) throw new ForbiddenError("Event is outside this organization");
  const admin = isAdminRole(actor.role);
  const self = participation?.profileId === actor.profileId;

  if (operation === "manage" || operation === "read_roster") {
    if (admin) return;
    throw new ForbiddenError();
  }

  if (event.status === "draft") {
    if (admin && operation === "read_description") return;
    throw new ForbiddenError();
  }
  if (operation === "read_member_event" && self && event.status === "published") return;
  if (operation === "read_description" && (event.status === "published" || admin || self)) return;
  if (operation === "read_own" && (admin || self)) return;
  if (operation === "mutate_own" && self && event.status === "published") return;
  if (
    operation === "mutate_confirmed_own" &&
    self &&
    event.status === "published" &&
    participation?.status === "confirmed"
  )
    return;
  throw new ForbiddenError();
}
