import { notFound } from "next/navigation";

import type { OrgFeature } from "@playa-os/casl/abilities";
import { requireAdminContext, requireOrgContext } from "@playa-os/portal-auth/context";
import { type EffectiveEventFeatures, getEffectiveEventFeatures } from "@playa-os/portal-data/org/event-features";

import { adminEventOperation, MEMBER_EVENT_OPTIONS, readRequestEventSelection } from "./request-event-context";

/** The portal shell a page renders in; it decides how the selected event is revalidated. */
export type EventFeatureSurface = "admin" | "member";

/**
 * Effective features for the request's org and selected event, revalidated the same way the
 * surface's layout revalidates it. Without a usable selected event the org's own features apply.
 * Deliberately uncached: event-dependent reads stay out of data caches (event-cache-isolation).
 */
export async function getRequestEventFeatures(surface: EventFeatureSurface): Promise<EffectiveEventFeatures> {
  // The admin surface re-checks admin access itself, so a guard never reads for a non-admin.
  const { orgId, profileId, role } = surface === "admin" ? await requireAdminContext() : await requireOrgContext();
  const actor = { orgId, profileId, role };
  const selection =
    surface === "admin"
      ? await readRequestEventSelection(actor, adminEventOperation(role))
      : await readRequestEventSelection(actor, "read_member_event", MEMBER_EVENT_OPTIONS);
  if (selection.status === "not_found") notFound();
  const features = await getEffectiveEventFeatures(orgId, selection.status === "selected" ? selection.event.id : null);
  // The org or event vanished mid-request: answer as not found rather than show gated pages.
  if (!features) notFound();
  return features;
}

/**
 * Route guard for a page whose data load resolves its own event scope rather than reading only the
 * request's selection (for example the active year's single event, or a record's own event). Pass
 * the event that load uses, or null on the annual path, where the organization's own features apply.
 */
export async function requireEventFeatureInScope(
  feature: OrgFeature,
  orgId: string,
  eventId: string | null,
): Promise<void> {
  const features = await getEffectiveEventFeatures(orgId, eventId);
  if (!features?.[feature]) notFound();
}

/**
 * Route guard for a page that belongs to one capability. It checks the request's explicit event
 * selection, else the organization's own features, which matches pages whose data reads only that
 * selection. A page that resolves another scope itself uses requireEventFeatureInScope instead. A feature that is off for the org or
 * the selected event answers 404, the same as a page that does not exist.
 */
export async function requireEventFeature(feature: OrgFeature, surface: EventFeatureSurface): Promise<void> {
  const features = await getRequestEventFeatures(surface);
  if (!features[feature]) notFound();
}
